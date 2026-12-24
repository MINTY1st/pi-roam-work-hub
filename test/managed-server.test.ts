// Managed runs on a real server: who may start, decide and stop one, what agents may still do beside it, and what the
// server's host does for the hub: `gh` and the Markdown mirror.

import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, sleep, until } from "@earendil-works/pi-roam/v1";
import { ServerCommands } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	type PagePerson,
	person,
	refused,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { DevflowRunId, OperationId, ProjectId } from "../src/contract.ts";
import { NOT_MANAGED } from "../src/domain/devflow-logic.ts";
import { OWNER_METHODS, WorkHubAgentRemote, WorkHubRemote } from "../src/own.ts";
import { DevflowRunsTableV2 } from "../src/server/tables.ts";
import { withFile } from "./execution-kit.ts";
import { withStore, writeRunV2 } from "./old-store.ts";
import { pluginCopy } from "./plugin-copy.ts";

const SESSION = "01900000-0000-7000-8000-000000000001" as SessionId;
const PR = "https://github.com/octo/hub/pull/7";

let folder: string;
let plugin: string;
let server: TestServer;
let owner: PagePerson;
const saved = { ...process.env };

/** A `gh` that answers `answer`, first on the path; and the mirror's root. */
async function hostFolder(answer: string): Promise<void> {
	folder = await mkdtemp(join(tmpdir(), "work-hub-host-"));
	await mkdir(join(folder, "bin"));
	const program = join(folder, "bin", "gh");
	await writeFile(program, `#!/bin/sh\necho called >> "${folder}/calls"\ncat <<'END'\n${answer}\nEND\n`);
	await chmod(program, 0o755);
	process.env.PATH = `${join(folder, "bin")}:${saved.PATH}`;
	process.env.PI_ROAM_WORK_HUB_MIRROR_ROOT = folder;
}

beforeEach(async () => {
	await hostFolder(JSON.stringify({ state: "OPEN", isDraft: false, mergeable: "CONFLICTING", statusCheckRollup: [] }));
	plugin = await pluginCopy();
	server = await testServer({ plugins: [plugin] }, context);
	owner = await machineOwner(server, context);
});

afterEach(async () => {
	await server?.close(context);
	process.env.PATH = saved.PATH;
	delete process.env.PI_ROAM_WORK_HUB_MIRROR_ROOT;
	for (const made of [folder, plugin]) await rm(made, { recursive: true, force: true });
});

async function openHub() {
	const hub = (await server.client(owner, context)).hold(WorkHubRemote, {}, context);
	await until(hub.snapshot, ({ version }) => version === 1, within("the hub", context));
	return hub;
}
type Hub = Awaited<ReturnType<typeof openHub>>;

async function started(hub: Hub) {
	const { projectId } = await hub.createProject({ title: "Search" }, context);
	const { taskId } = await hub.createTask({ projectId, title: "Index" }, context);
	const { runId } = await hub.startManagedRun(
		{ taskId, goal: "Up to the PR", operationId: "operation-1" as OperationId },
		context,
	);
	return { projectId, taskId, runId };
}
const runOf = (hub: Hub, id: DevflowRunId) => hub.snapshot.value.devflows.find(({ runId }) => runId === id);

it("T121 reads the runs of version 0.2 as ones that no provider works on, and goes on with them", () =>
	withFile(async (path) => {
		assert.equal(DevflowRunsTableV2.fingerprint, "a29216b0d604a9a1", "the table as version 0.2 declared it");
		const by = { note: "Good", actor: "owner", overrideMustFix: false, atMs: 5 } as const;
		const old = {
			runId: "run" as DevflowRunId,
			projectId: "project" as ProjectId,
			title: "Search",
			branch: "feature/search",
			preset: "standard",
			currentStage: "implement",
			gateStatus: "running",
			testsPassed: 3,
			testsTotal: 4,
			mustFixCount: 0,
			createdAtMs: 1,
			updatedAtMs: 5,
		} as const;
		const stages = [{ stage: "implement" as const, status: "active" as const, summary: "Half" }];
		const decisions = [{ action: "approve" as const, stage: "plan" as const, ...by }];
		await writeRunV2(path, { ...old, stages, decisions });
		await withStore(path, async (store) => {
			const none = { taskId: null, sessionId: null, prUrl: null };
			assert.deepEqual(store.snapshot.value.devflows, [{ ...old, ...NOT_MANAGED, ...none, stages, decisions }]);
			await store.updateDevflow({ runId: old.runId, testsPassed: 4 }, context);
			assert.equal(store.snapshot.value.devflows[0]?.testsPassed, 4);
		});
	}));

it("T122 lets an owner alone start, decide and stop a managed run", async () => {
	const hub = await openHub();
	const { runId } = await started(hub);
	const run = runOf(hub, runId);
	assert.deepEqual([run?.managed, run?.ownerPersonId], [true, owner.person]);
	const ann = await server.client(await person(server, { name: "Ann" }, context), context);
	await refused(ann.get(WorkHubRemote, {}, context), "forbidden");
	const worker = await server.client({ kind: "worker", session: SESSION }, context);
	await refused(worker.get(WorkHubRemote, {}, context), "forbidden");
	const approval = { runId, stage: "design", action: "approve", note: "", gateRevision: 1 } as const;
	await refused(hub.decideGate({ ...approval, operationId: "operation-2" as OperationId }, context), "invalid");
	await hub.stopManagedRun({ runId, operationId: "operation-3" as OperationId }, context);
	await hub.stopManagedRun({ runId, operationId: "operation-3" as OperationId }, context);
	assert.equal(runOf(hub, runId)?.executionState, "stopped");
});

it("T124 gives a session's agents none of the owner's methods", async () => {
	const worker = await server.client({ kind: "worker", session: SESSION }, context);
	const held = await worker.get(WorkHubAgentRemote, { session: SESSION }, context);
	for (const name of ["startManagedRun", "decideGate", "stopManagedRun", "syncPrStatus"]) {
		assert.ok(name in OWNER_METHODS, name);
		assert.equal(name in held, false, name);
	}
});

it("T125 keeps the rest of the hub at work without a provider", async () => {
	const hub = await openHub();
	const { runId } = await started(hub);
	assert.equal(runOf(hub, runId)?.executionState, "awaiting_provider");
	assert.deepEqual(hub.snapshot.value.providerStatus, {
		state: "unconfigured",
		providerId: null,
		displayName: null,
		providerCount: 0,
	});
	const brief = { title: "Login", briefId: "ABC-01", specs: [], adrs: [], tasks: [{ title: "Form" }] };
	const handed = await hub.intakeHandoff({ ...brief, devflow: { branch: "feature/login" } }, context);
	const manual = handed.runId ?? assert.fail("no run");
	await hub.updateDevflow({ runId: manual, gateStatus: "awaiting_approval", mustFixCount: 1 }, context);
	const stage = runOf(hub, manual)?.currentStage ?? "design";
	await hub.decideGate({ runId: manual, stage, action: "approve", note: "Known", overrideMustFix: true }, context);
	assert.equal(runOf(hub, manual)?.decisions.length, 1);
	const commands = await server.host.registry(ServerCommands, context);
	const answer = await commands.value.get("work-hub-status")?.run(context, { briefId: "ABC-01" });
	const { version, runs } = answer as { version: number; runs: object[] };
	assert.deepEqual([version, runs.length], [1, 1]);
	const added = Object.keys(NOT_MANAGED).filter((name) => name in (runs[0] ?? {}));
	assert.deepEqual(added, [], "its answer has nothing new");
	assert.deepEqual(server.errors, []);
});

it("T129 asks gh once when a run gets its pull request, and again when the owner asks", async () => {
	const hub = await openHub();
	const { projectId } = await hub.createProject({ title: "Search" }, context);
	const { runId } = await hub.createDevflow({ projectId, title: "Search", branch: "feature/search" }, context);
	await refused(hub.syncPrStatus({ runId }, context), "invalid");
	await hub.updateDevflow({ runId, prUrl: PR }, context);
	await until(hub.snapshot, () => runOf(hub, runId)?.prSync !== null, within("the pull request", context));
	const { status, prState, mergeConflict } = runOf(hub, runId)?.prSync ?? {};
	assert.deepEqual([status, prState, mergeConflict], ["synced", "open", "conflicting"]);
	const { prSync } = await hub.syncPrStatus({ runId }, context);
	assert.equal(prSync?.status, "synced");
	assert.equal(await readFile(join(folder, "calls"), "utf8"), "called\ncalled\n");
	await rm(join(folder, "bin", "gh"));
	process.env.PATH = join(folder, "bin");
	assert.equal((await hub.syncPrStatus({ runId }, context)).prSync?.status, "unavailable");
	await hub.updateDevflow({ runId, prUrl: "https://example.com/pull/7" }, context);
	assert.equal(runOf(hub, runId)?.prSync, null, "what was said of another address is gone");
	assert.deepEqual(server.errors, []);
});

it("T128 mirrors what the owner writes, soon after", async () => {
	const hub = await openHub();
	const { projectId } = await hub.createProject({ title: "Search" }, context);
	await hub.putSpec({ projectId, spec: { title: "Fast enough" } }, context);
	const specs = join(folder, ".pi-roam", "work-hub", "projects");
	const index = join(folder, ".pi-roam", "work-hub", "INDEX.md");
	const text = async (path: string) => readFile(path, "utf8").catch(() => "");
	const mirrored = async () => {
		const listed = await text(index);
		const slug = /projects\/([^/)]+)\//.exec(listed)?.[1];
		return { listed, written: slug === undefined ? "" : await text(join(specs, slug, "specs.md")) };
	};
	// The index is written before the files it lists, so it alone does not tell that the spec is there.
	let seen = await mirrored();
	for (let tries = 0; tries < 100; tries++) {
		if (seen.listed.includes("Search") && seen.written.includes("Fast enough")) break;
		await sleep(50, context);
		seen = await mirrored();
	}
	assert.match(seen.listed, /Search/);
	assert.match(seen.written, /Fast enough/);
	assert.deepEqual(server.errors, []);
});
