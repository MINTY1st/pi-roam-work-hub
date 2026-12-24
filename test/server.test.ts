// The hub on a real server: who may hold it, what each write leaves in the snapshot, what is refused at the server's
// border, that a handoff and a project's removal are whole, and that pages and restarts see the same data.

import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { afterEach, beforeEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type Host,
	type JsonValue,
	type PersonId,
	type PiRoamPrincipal,
	type SessionId,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { OneThing, ServerCommands, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	type PagePerson,
	person,
	refused,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { type DevflowRunId, type ProjectId, WorkHubToolsKind } from "../src/contract.ts";
import { NOT_MANAGED } from "../src/domain/devflow-logic.ts";
import { diagramProblem } from "../src/domain/domain.ts";
import {
	type DevflowRun,
	LIMITS,
	NODE_KINDS,
	OWNER_METHODS,
	PIPELINE_PRESETS,
	PRESET_STAGES,
	type Project,
	SHARED_METHODS,
	TASK_COLUMNS,
	type Task,
	WorkHubAgentRemote,
	WorkHubRemote,
	type WorkHubSnapshot,
} from "../src/own.ts";
import { SAMPLE_PROJECT_ID } from "../src/server/sample-project.ts";
import { DevflowRunsTableV1, ProjectsTableV1 } from "../src/server/tables.ts";
import { BAD_BRIEF_IDS } from "./brief-ids.ts";
import { withStore, writeOldProject, writeOldRun } from "./old-store.ts";
import { pluginCopy } from "./plugin-copy.ts";

const SESSION = "01900000-0000-7000-8000-000000000001" as SessionId;
const OTHER_SESSION = "01900000-0000-7000-8000-000000000002" as SessionId;

let plugin: string;
let server: TestServer;
let owner: PagePerson;

beforeEach(async () => {
	plugin = await pluginCopy();
	server = await testServer({ plugins: [plugin] }, context);
	owner = await machineOwner(server, context);
});

afterEach(async () => {
	await server?.close(context);
	await rm(plugin, { recursive: true, force: true });
});

/** An owner's page: its hub, and waits for what the page shows. */
async function openHub(client?: Host<PiRoamPrincipal>) {
	const page = client ?? (await server.client(owner, context));
	const hub = page.hold(WorkHubRemote, {}, context);
	const shows = (done: (snapshot: WorkHubSnapshot) => boolean, what: string) =>
		until(hub.snapshot, done, within(what, context));
	await shows(({ version }) => version === 1, "the hub");
	return { page, hub, shows };
}
type Hub = Awaited<ReturnType<typeof openHub>>["hub"];

const project = (hub: Hub, id: ProjectId): Project => {
	const found = hub.snapshot.value.projects.find(({ projectId }) => projectId === id);
	assert.ok(found, "the project is shown");
	return found;
};
const run = (hub: Hub, id: DevflowRunId): DevflowRun => {
	const found = hub.snapshot.value.devflows.find(({ runId }) => runId === id);
	assert.ok(found, "the run is shown");
	return found;
};
const column = (hub: Hub, name: Task["column"]): string[] =>
	hub.snapshot.value.tasks
		.filter((task) => task.column === name)
		.sort((left, right) => left.order - right.order)
		.map(({ title }) => title);

/** What a call came to: "ok", or its error's code. */
const outcome = (call: Promise<unknown>): Promise<string> =>
	call.then(
		() => "ok",
		(error: { code?: string }) => error.code ?? "no code",
	);

it("T019 lets an owner in, and neither another person nor the server itself", async () => {
	const { hub } = await openHub();
	assert.deepEqual(hub.snapshot.value.projects, []);
	const ann = await person(server, { name: "Ann" }, context);
	const client = await server.client(ann, context);
	const held = client.hold(WorkHubRemote, {}, context);
	await until(held.state, ({ kind }) => kind !== "loading", within("the refusal", context));
	assert.equal(held.state.value.kind, "failed");
	await refused(client.get(WorkHubRemote, {}, context), "forbidden");
	await refused(
		server.host.root((ctx) => ctx.get(WorkHubRemote, {}), context),
		"forbidden",
	);
	assert.deepEqual(server.errors, []);
});

it("T020 keeps a project with its specs, decision records and diagram, and shows each write", async () => {
	const { hub } = await openHub();
	const { projectId } = await hub.createProject({ title: " Search ", summary: "Find things" }, context);
	assert.deepEqual([project(hub, projectId).title, project(hub, projectId).status], ["Search", "active"]);
	await hub.updateProject({ projectId, background: "Slow today", status: "paused" }, context);
	const { summary, background, status } = project(hub, projectId);
	assert.deepEqual([summary, background, status], ["Find things", "Slow today", "paused"]);

	const { specId } = await hub.putSpec({ projectId, spec: { title: "Fast", detail: "Under 50 ms" } }, context);
	const second = await hub.putSpec({ projectId, spec: { title: "Offline" } }, context);
	await hub.putSpec({ projectId, spec: { specId, title: "Faster" } }, context);
	assert.deepEqual(project(hub, projectId).specs, [
		{ specId, title: "Faster", detail: "Under 50 ms" },
		{ specId: second.specId, title: "Offline", detail: "" },
	]);
	await hub.removeSpec({ projectId, specId }, context);
	assert.deepEqual(
		project(hub, projectId).specs.map(({ title }) => title),
		["Offline"],
	);

	const { adrId } = await hub.putAdr({ projectId, adr: { title: "Use SQLite", rationale: "One file" } }, context);
	await hub.putAdr({ projectId, adr: { adrId, title: "Use SQLite", status: "superseded" } }, context);
	const [adr] = project(hub, projectId).adrs;
	assert.deepEqual([adr?.adrId, adr?.status, adr?.rationale], [adrId, "superseded", "One file"]);
	await hub.removeAdr({ projectId, adrId }, context);
	assert.deepEqual(project(hub, projectId).adrs, []);

	const diagram = {
		title: "Flow",
		direction: "lr" as const,
		nodes: [
			{ id: "page", label: "Page", subtitle: "", kind: "actor" as const },
			{ id: "index", label: "Index", subtitle: "", kind: "store" as const },
		],
		edges: [{ id: "asks", from: "page", to: "index", label: "asks" }],
	};
	await hub.setDiagram({ projectId, diagram }, context);
	assert.deepEqual(project(hub, projectId).diagram, diagram);
});

it("T021 makes, moves, orders, links, dates and removes tasks", async () => {
	const { hub } = await openHub();
	const { projectId } = await hub.createProject({ title: "Search" }, context);
	const make = async (title: string) => (await hub.createTask({ projectId, title }, context)).taskId;
	const first = await make("First");
	await make("Second");
	const third = await make("Third");
	assert.deepEqual(column(hub, "backlog"), ["First", "Second", "Third"]);
	await hub.updateTask({ taskId: third, order: 0 }, context);
	assert.deepEqual(column(hub, "backlog"), ["Third", "First", "Second"]);
	for (const name of ["in_progress", "review", "done"] as const) {
		await hub.updateTask({ taskId: first, column: name }, context);
		assert.deepEqual(column(hub, name), ["First"]);
	}
	assert.deepEqual(column(hub, "backlog"), ["Third", "Second"]);
	const planned = { sessionId: SESSION, startDate: "2026-12-01", dueDate: "2026-12-24", tags: ["ui"] };
	await hub.updateTask({ taskId: first, ...planned, priority: "urgent" }, context);
	const shown = () => hub.snapshot.value.tasks.find(({ taskId }) => taskId === first);
	assert.deepEqual({ ...shown(), ...planned, priority: "urgent" }, shown());
	await hub.updateTask({ taskId: first, sessionId: null, dueDate: null }, context);
	assert.deepEqual([shown()?.sessionId, shown()?.dueDate, shown()?.startDate], [null, null, "2026-12-01"]);
	await hub.deleteTask({ taskId: first }, context);
	assert.equal(shown(), undefined);
});

it("T022 refuses unknown projects, bad links, dates and diagrams, and more than the hub holds", async () => {
	const { hub } = await openHub();
	const { projectId } = await hub.createProject({ title: "Search" }, context);
	const { taskId } = await hub.createTask({ projectId, title: "First" }, context);
	const other = await hub.createProject({ title: "Other" }, context);
	const kept = hub.snapshot.value;
	const nowhere = "nowhere" as ProjectId;
	const node = { id: "page", label: "Page", subtitle: "", kind: "actor" as const };
	const edges = [{ id: "asks", from: "page", to: "gone", label: "" }];
	const calls = {
		"task of no project": hub.createTask({ projectId: nowhere, title: "Lost" }, context),
		"run of no project": hub.createDevflow({ projectId: nowhere, title: "Lost" }, context),
		"run of another project's task": hub.createDevflow(
			{ projectId: other.projectId, title: "Lost", taskId },
			context,
		),
		"a script as PR link": hub.createDevflow({ projectId, title: "Bad", prUrl: "javascript:alert(1)" }, context),
		"a blank title": hub.createProject({ title: "   " }, context),
		"a day that is none": hub.updateTask({ taskId, dueDate: "2026-02-30" }, context),
		"due before its start": hub.updateTask({ taskId, startDate: "2026-02-03", dueDate: "2026-02-01" }, context),
		"a session id with a slash": hub.updateTask({ taskId, sessionId: "../else" }, context),
		"an edge to no node": hub.setDiagram(
			{ projectId, diagram: { title: "", direction: "lr", nodes: [node], edges } },
			context,
		),
		"a title too long": hub.createProject({ title: "x".repeat(LIMITS.title + 1) }, context),
	};
	const outcomes = await Promise.all(Object.entries(calls).map(async ([name, call]) => [name, await outcome(call)]));
	assert.deepEqual(
		outcomes,
		Object.keys(calls).map((name) => [name, "invalid"]),
	);
	assert.deepEqual(hub.snapshot.value, kept, "nothing was written");

	const specs = Array.from({ length: LIMITS.specs }, (_, index) => ({ title: `Spec ${index}` }));
	const full = await hub.intakeHandoff({ title: "Full", specs, adrs: [], tasks: [{ title: "One" }] }, context);
	await refused(hub.putSpec({ projectId: full.projectId, spec: { title: "One more" } }, context), "invalid");
	assert.equal(project(hub, full.projectId).specs.length, LIMITS.specs);
});

it("T023 runs a devflow through its gate, keeps every decision, and counts what waits", async () => {
	const { hub } = await openHub();
	const waiting = () => hub.snapshot.value.summary.pendingApprovalsCount;
	const { projectId } = await hub.createProject({ title: "Search" }, context);
	const twoStage = { projectId, title: "Search", branch: "feature/search", preset: "two_stage" } as const;
	const { runId } = await hub.createDevflow(twoStage, context);
	assert.deepEqual([run(hub, runId).currentStage, run(hub, runId).gateStatus, waiting()], ["design", "running", 0]);
	await hub.updateDevflow({ runId, gateStatus: "awaiting_approval", prUrl: "https://example.com/pull/1" }, context);
	assert.equal(waiting(), 1);
	const decide = (action: "approve" | "request_changes", note: string, stage: DevflowRun["currentStage"]) =>
		hub.decideGate({ runId, stage, action, note }, context);
	await refused(decide("request_changes", " ", "design"), "invalid");
	await decide("request_changes", "Name the limits", "design");
	assert.deepEqual([run(hub, runId).gateStatus, waiting()], ["changes_requested", 0]);
	await hub.updateDevflow({ runId, gateStatus: "awaiting_approval", mustFixCount: 2 }, context);
	await refused(decide("approve", "", "design"), "invalid");
	await hub.updateDevflow({ runId, mustFixCount: 0 }, context);
	await decide("approve", "Good", "design");
	await refused(decide("approve", "Again", "design"), "invalid");
	const { currentStage, decisions, prUrl } = run(hub, runId);
	assert.deepEqual([currentStage, waiting(), prUrl], ["implement", 0, "https://example.com/pull/1"]);
	assert.deepEqual(
		decisions.map(({ action, stage, note, actor }) => [action, stage, note, actor]),
		[
			["request_changes", "design", "Name the limits", "owner"],
			["approve", "design", "Good", "owner"],
		],
	);
	assert.ok(decisions.every(({ atMs }) => Math.abs(Date.now() - atMs) < 60_000));
});

it("T024 takes a handoff in whole, or nothing of it", async () => {
	const { hub } = await openHub();
	const handoff = {
		title: "Search",
		background: "Slow today",
		specs: [{ title: "Fast" }, { title: "Offline" }],
		adrs: [{ title: "Use SQLite", decision: "One file" }],
		tasks: [{ title: "Index" }, { title: "Sketch", done: true }],
		priority: "high" as const,
		dueDate: "2026-12-24",
		sessionId: SESSION,
		devflow: { branch: "feature/search" },
	};
	const answer = await hub.intakeHandoff(handoff, context);
	const made = project(hub, answer.projectId);
	assert.deepEqual([made.specs.length, made.adrs[0]?.decision, made.background], [2, "One file", "Slow today"]);
	assert.deepEqual([column(hub, "backlog"), column(hub, "done")], [["Index"], ["Sketch"]]);
	assert.deepEqual(
		hub.snapshot.value.tasks.map(({ priority, dueDate, sessionId }) => [priority, dueDate, sessionId]),
		[
			["high", "2026-12-24", SESSION],
			["high", "2026-12-24", SESSION],
		],
	);
	assert.ok(answer.runId);
	assert.deepEqual([run(hub, answer.runId).branch, answer.taskIds.length], ["feature/search", 2]);

	const kept = hub.snapshot.value;
	const late = { ...handoff, tasks: [{ title: "Index" }, { title: "  " }] };
	await refused(hub.intakeHandoff(late, context), "invalid");
	assert.deepEqual(hub.snapshot.value, kept, "the project written before the bad task is gone too");
});

it("T025 removes a project with its tasks and runs, and no other's", async () => {
	const { hub } = await openHub();
	const make = (title: string) =>
		hub.intakeHandoff({ title, specs: [], adrs: [], tasks: [{ title }], devflow: { branch: title } }, context);
	const gone = await make("Gone");
	const stays = await make("Stays");
	await hub.deleteProject({ projectId: gone.projectId }, context);
	const { projects, tasks, devflows } = hub.snapshot.value;
	assert.deepEqual(
		[projects, tasks, devflows].map((rows) => rows.map(({ projectId }) => projectId)),
		[[stays.projectId], [stays.projectId], [stays.projectId]],
	);
});

it("T026 shows one page's write on another", async () => {
	const { hub } = await openHub();
	const other = await openHub();
	await hub.createProject({ title: "Search" }, context);
	const appeared = await Promise.race([
		other.shows(({ projects }) => projects[0]?.title === "Search", "the project").then(() => true),
		new Promise((resolve) => setTimeout(resolve, 5000, false)),
	]);
	assert.equal(appeared, true);
});

it("T027 keeps everything over a restart", async () => {
	const { hub } = await openHub();
	const answer = await hub.intakeHandoff(
		{
			title: "Search",
			specs: [{ title: "Fast" }],
			adrs: [{ title: "Use SQLite" }],
			tasks: [{ title: "Index" }],
			sessionId: SESSION,
			devflow: { branch: "feature/search", preset: "two_stage" },
		},
		context,
	);
	const { projectId, runId } = answer;
	assert.ok(runId);
	const node = { id: "page", label: "Page", subtitle: "", kind: "actor" as const };
	await hub.setDiagram({ projectId, diagram: { title: "Flow", direction: "tb", nodes: [node], edges: [] } }, context);
	await hub.updateDevflow({ runId, gateStatus: "awaiting_approval", testsPassed: 3, testsTotal: 4 }, context);
	await hub.decideGate({ runId, stage: "design", action: "approve", note: "Good" }, context);
	const kept = hub.snapshot.value;
	server = await server.restart(context);
	const restarted = await openHub();
	assert.deepEqual(restarted.hub.snapshot.value, kept);
	assert.equal(run(restarted.hub, runId).decisions.length, 1);
});

it("T028 lets only the session's own worker hold its agents' hub", async () => {
	const ann = await person(server, { name: "Ann" }, context);
	const callers: Record<string, PiRoamPrincipal> = {
		owner,
		"another person": ann,
		"another session": { kind: "worker", session: OTHER_SESSION },
		"its own worker": { kind: "worker", session: SESSION },
	};
	const outcomes: Record<string, string> = {};
	for (const [name, principal] of Object.entries(callers)) {
		const client = await server.client(principal, context);
		outcomes[name] = await outcome(client.get(WorkHubAgentRemote, { session: SESSION }, context));
	}
	outcomes.server = await outcome(
		server.host.root((ctx) => ctx.get(WorkHubAgentRemote, { session: SESSION }), context),
	);
	assert.deepEqual(outcomes, {
		owner: "forbidden",
		"another person": "forbidden",
		"another session": "forbidden",
		"its own worker": "ok",
		server: "forbidden",
	});
	const worker = await server.client({ kind: "worker", session: SESSION }, context);
	const held = await worker.get(WorkHubAgentRemote, { session: SESSION }, context);
	assert.equal("decideGate" in held, false);
	await refused(held.read({}, context), "forbidden");
});

it("T056 reads the runs that the first release stored as two-stage ones, and goes on with them", async () => {
	assert.equal(DevflowRunsTableV1.fingerprint, "2e2732a58903aae0", "the table as the first release declared it");
	const folder = await mkdtemp(join(tmpdir(), "work-hub-store-"));
	const path = join(folder, "store.db");
	const stage = (name: "implement" | "verify" | "stage1" | "stage2" | "pr", status: "active" | "pending") =>
		({ stage: name, status, summary: "" }) as const;
	const old = {
		runId: "run" as DevflowRunId,
		projectId: "project" as ProjectId,
		title: "Search",
		branch: "feature/search",
		prUrl: "https://example.com/pull/1",
		currentStage: "implement",
		gateStatus: "awaiting_approval",
		testsPassed: 3,
		testsTotal: 4,
		mustFixCount: 1,
		stages: [
			{ stage: "design", status: "passed", summary: "Two tables" },
			stage("implement", "active"),
			...(["verify", "stage1", "stage2", "pr"] as const).map((name) => stage(name, "pending")),
		],
		decisions: [
			{ action: "approve", stage: "design", note: "Good", actor: "owner", overrideMustFix: false, atMs: 5 },
		],
		createdAtMs: 1,
		updatedAtMs: 5,
	} as const;
	try {
		await writeOldRun(path, { ...old, stages: [...old.stages], decisions: [...old.decisions] });
		await withStore(path, async (store) => {
			const [read] = store.snapshot.value.devflows;
			assert.deepEqual(read, { ...old, ...NOT_MANAGED, taskId: null, sessionId: null, preset: "two_stage" });
			await store.updateDevflow({ runId: old.runId, mustFixCount: 0, stageSummary: "Built" }, context);
			const draft = { runId: old.runId, stage: "implement", action: "approve", note: "Go" } as const;
			await store.decideGate({ personId: "owner" as PersonId, draft }, context);
		});
		await withStore(path, async (store) => {
			const [kept] = store.snapshot.value.devflows;
			assert.deepEqual([kept?.preset, kept?.currentStage, kept?.gateStatus], ["two_stage", "verify", "approved"]);
			assert.deepEqual(
				kept?.stages.slice(0, 3).map(({ status, summary }) => [status, summary]),
				[
					["passed", "Two tables"],
					["passed", "Built"],
					["active", ""],
				],
			);
			assert.deepEqual(
				kept?.decisions.map(({ note }) => note),
				["Good", "Go"],
			);
		});
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

/** A project as the first releases stored it: no column for a brief's ID. */
const OLD_PROJECT = {
	projectId: "project" as ProjectId,
	title: "Search",
	summary: "Find things",
	background: "Slow today",
	status: "paused",
	specs: [{ specId: "spec", title: "Fast", detail: "Under 50 ms" }],
	adrs: [
		{
			adrId: "adr",
			title: "Use SQLite",
			status: "accepted",
			context: "",
			decision: "One file",
			rationale: "",
			alternatives: "",
			updatedAtMs: 2,
		},
	],
	diagram: {
		title: "Flow",
		direction: "tb",
		nodes: [{ id: "page", label: "Page", subtitle: "", kind: "actor" }],
		edges: [],
	},
	createdAtMs: 1,
	updatedAtMs: 2,
} satisfies Omit<Project, "briefId">;

it("T077 reads the projects that the first releases stored as ones without a brief's ID, and edits them", async () => {
	assert.equal(ProjectsTableV1.fingerprint, "1fe01cb7c817932e", "the table as the first releases declared it");
	const folder = await mkdtemp(join(tmpdir(), "work-hub-store-"));
	const path = join(folder, "store.db");
	const { projectId } = OLD_PROJECT;
	try {
		await writeOldProject(path, OLD_PROJECT);
		await withStore(path, async (store) => {
			assert.deepEqual(store.snapshot.value.projects, [{ ...OLD_PROJECT, briefId: null }]);
			await store.updateProject({ projectId, title: "Search again" }, context);
		});
		await withStore(path, async (store) => {
			const [kept] = store.snapshot.value.projects;
			assert.ok(kept && kept.updatedAtMs > OLD_PROJECT.updatedAtMs);
			const { updatedAtMs } = kept;
			assert.deepEqual(kept, { ...OLD_PROJECT, title: "Search again", briefId: null, updatedAtMs });
		});
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

it("T057 makes a run or a brief's run of the preset asked for, standard when none is, and keeps it", async () => {
	const { hub } = await openHub();
	const { projectId } = await hub.createProject({ title: "Search" }, context);
	const made: Record<string, [string, string]> = {};
	for (const preset of [...PIPELINE_PRESETS, undefined]) {
		const asked = preset === undefined ? {} : { preset };
		const kept: [string, string] = [preset ?? "standard", PRESET_STAGES[preset ?? "standard"][0]];
		const { runId } = await hub.createDevflow({ projectId, title: "Run", ...asked }, context);
		made[runId] = kept;
		const brief = { title: "Brief", specs: [], adrs: [], tasks: [{ title: "One" }] };
		const answer = await hub.intakeHandoff({ ...brief, devflow: { branch: "", ...asked } }, context);
		made[answer.runId ?? assert.fail("a run was asked for")] = kept;
	}
	const shown = (hubNow: Hub) =>
		Object.fromEntries(
			hubNow.snapshot.value.devflows.map(({ runId, preset, currentStage, stages }) => {
				assert.deepEqual(
					stages.map(({ stage }) => stage),
					PRESET_STAGES[preset],
				);
				return [runId, [preset, currentStage]];
			}),
		);
	assert.equal(made[Object.keys(made).at(-1) ?? ""]?.[1], "plan");
	assert.deepEqual(shown(hub), made);
	server = await server.restart(context);
	assert.deepEqual(shown((await openHub()).hub), made);
});

/** What the hub holds, in numbers: projects, tasks, runs. */
const counts = ({ snapshot }: Hub): number[] => {
	const { projects, tasks, devflows } = snapshot.value;
	return [projects.length, tasks.length, devflows.length];
};

/** The smallest brief there is, with a run. */
const BRIEF = { title: "Search", specs: [], adrs: [], tasks: [{ title: "Index" }], devflow: { branch: "" } };

it("T078 starts a project whole from a brief with an ID, and keeps the ID over a restart", async () => {
	const { hub } = await openHub();
	assert.equal(await outcome(hub.intakeHandoff({ ...BRIEF, briefId: "ABC-01" }, context)), "ok");
	assert.deepEqual(counts(hub), [1, 1, 1]);
	const kept = hub.snapshot.value;
	assert.equal(kept.projects[0]?.briefId, "ABC-01");
	server = await server.restart(context);
	assert.deepEqual((await openHub()).hub.snapshot.value, kept);
});

it("T079 refuses a second project from the same brief, naming the first, until that is deleted", async () => {
	const { hub } = await openHub();
	const brief = { ...BRIEF, briefId: "ABC-01" };
	const { projectId } = await hub.intakeHandoff(brief, context);
	const kept = hub.snapshot.value;
	const said = await hub.intakeHandoff(brief, context).then(
		() => "ok",
		(error: Error) => error.message,
	);
	assert.match(said, new RegExp(`the brief ABC-01 already has the project ${projectId}`));
	assert.deepEqual(hub.snapshot.value, kept, "nothing was written");

	await hub.deleteProject({ projectId }, context);
	const both = await Promise.all([1, 2].map(() => outcome(hub.intakeHandoff(brief, context))));
	assert.deepEqual(both.sort(), ["invalid", "ok"]);
	assert.deepEqual(counts(hub), [1, 1, 1]);
	assert.notEqual(hub.snapshot.value.projects[0]?.projectId, projectId);
});

it("T080 starts a project each time from a brief without an ID", async () => {
	const { hub } = await openHub();
	for (const _ of [1, 2]) await hub.intakeHandoff(BRIEF, context);
	assert.deepEqual(counts(hub), [2, 2, 2]);
	assert.deepEqual(
		hub.snapshot.value.projects.map(({ briefId }) => briefId),
		[null, null],
	);
});

it("T081 refuses a brief whose ID has another form, and writes nothing of it", async () => {
	const { hub } = await openHub();
	for (const briefId of BAD_BRIEF_IDS)
		assert.equal(
			await outcome(hub.intakeHandoff({ ...BRIEF, briefId }, context)),
			"invalid",
			JSON.stringify(briefId),
		);
	assert.deepEqual(counts(hub), [0, 0, 0]);
	for (const briefId of ["ABC", "x".repeat(64)]) await hub.intakeHandoff({ ...BRIEF, briefId }, context);
	assert.deepEqual(counts(hub), [2, 2, 2]);
});

it("T081 checks a brief's ID in the store too, whoever calls it", async () => {
	const folder = await mkdtemp(join(tmpdir(), "work-hub-store-"));
	try {
		await withStore(join(folder, "store.db"), async (store) => {
			for (const briefId of BAD_BRIEF_IDS)
				assert.equal(await outcome(store.intakeHandoff({ ...BRIEF, briefId }, context)), "invalid", briefId);
			assert.deepEqual(store.snapshot.value.projects, []);
		});
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

it("T082 keeps a project's brief ID, or its lack of one, through every edit", async () => {
	const { hub } = await openHub();
	const node = { id: "page", label: "Page", subtitle: "", kind: "actor" as const };
	for (const brief of [{ ...BRIEF, briefId: "ABC-01" }, BRIEF]) {
		const { projectId } = await hub.intakeHandoff(brief, context);
		const { briefId } = project(hub, projectId);
		for (const other of ["ABC-02", null]) {
			const change = { projectId, title: "Taken over", briefId: other };
			assert.equal(await outcome(hub.updateProject(change, context)), "invalid", String(other));
		}
		assert.equal(project(hub, projectId).title, "Search");

		const texts = { title: "Find", summary: "Find things", background: "Slow today", status: "paused" } as const;
		await hub.updateProject({ projectId, ...texts }, context);
		const { specId } = await hub.putSpec({ projectId, spec: { title: "Fast" } }, context);
		await hub.putSpec({ projectId, spec: { title: "Offline" } }, context);
		await hub.removeSpec({ projectId, specId }, context);
		const { adrId } = await hub.putAdr({ projectId, adr: { title: "Use SQLite" } }, context);
		await hub.putAdr({ projectId, adr: { title: "Use one file" } }, context);
		await hub.removeAdr({ projectId, adrId }, context);
		const diagram = { title: "Flow", direction: "lr" as const, nodes: [node], edges: [] };
		await hub.setDiagram({ projectId, diagram }, context);

		const { specs, adrs, ...edited } = project(hub, projectId);
		assert.deepEqual({ ...edited, ...texts, diagram, briefId }, edited);
		assert.deepEqual(
			[...specs, ...adrs].map(({ title }) => title),
			["Offline", "Use one file"],
		);
	}
	assert.deepEqual(hub.snapshot.value.projects.map(({ briefId }) => briefId).sort(), ["ABC-01", null]);
});

const STATUS = "work-hub-status";

/** Runs the status command over the data directory's socket, as another process of the owner's does. */
async function askSocket(given?: JsonValue) {
	const socket = connect(join(server.dataDir, "server.sock"));
	socket.write(`${JSON.stringify({ kind: "command", name: STATUS, args: given })}\n`);
	return JSON.parse(await text(socket));
}

const BAD_STATUS_ARGS: readonly (JsonValue | undefined)[] = [
	undefined,
	null,
	"ABC-01",
	{},
	{ briefId: 1 },
	{ briefId: null },
	{ briefId: "ABC-01", projectId: "project" },
	...BAD_BRIEF_IDS.map((briefId) => ({ briefId })),
];

it("T087 answers a brief's status to a command of the server's, which writes nothing", async () => {
	const { hub } = await openHub();
	const { projectId, runId } = await hub.intakeHandoff({ ...BRIEF, briefId: "ABC-01" }, context);
	const kept = hub.snapshot.value;
	const commands = await server.host.registry(ServerCommands, context);
	assert.ok(commands.value.has(STATUS), "the command is there");
	const ask = (given?: JsonValue) => commands.value.get(STATUS)?.run(context, given) ?? assert.fail("no command");

	const found = await ask({ briefId: "ABC-01" });
	const shown = found as { kind: string; project: { projectId: string }; runs: { runId: string }[] };
	assert.deepEqual([shown.kind, shown.project.projectId, shown.runs[0]?.runId], ["found", projectId, runId]);
	assert.deepEqual(await askSocket({ briefId: "ABC-01" }), { kind: "answer", value: found });
	const none = { version: 1, kind: "not-found", briefId: "abc-01" };
	assert.deepEqual(await askSocket({ briefId: "abc-01" }), { kind: "answer", value: none });

	for (const given of BAD_STATUS_ARGS) {
		assert.equal(await outcome(ask(given)), "invalid", JSON.stringify(given));
		const { kind, error } = await askSocket(given);
		assert.equal(kind, "failed", JSON.stringify(given));
		assert.match(error, /work-hub-status: /);
	}
	assert.deepEqual(hub.snapshot.value, kept, "nothing was written");

	server = await server.restart(context);
	assert.deepEqual(
		await askSocket({ briefId: "ABC-01" }),
		{ kind: "answer", value: found },
		"the first call after it",
	);
	assert.deepEqual(server.errors, []);
});

it("T088 keeps a stage's summary of 2,000 characters whole, and a project's own at 400", async () => {
	const { hub } = await openHub();
	const { projectId, runId } = await hub.intakeHandoff({ ...BRIEF, briefId: "ABC-01" }, context);
	assert.ok(runId !== null);
	const plan = "Step\n".repeat(400);
	const report = (stageSummary: string) => outcome(hub.updateDevflow({ runId, stageSummary }, context));
	assert.deepEqual([plan.length, await report(plan), await report(`${plan}x`)], [2000, "ok", "invalid"]);
	assert.equal(hub.snapshot.value.devflows[0]?.stages[0]?.summary, plan);
	const describe = (summary: string) => outcome(hub.updateProject({ projectId, summary }, context));
	assert.deepEqual([await describe("x".repeat(400)), await describe("x".repeat(401))], ["ok", "invalid"]);
});

it("T058 loads a whole sample project at one call, and keeps it over a restart", async () => {
	const { hub } = await openHub();
	const answer = await hub.loadSampleProject({}, context);
	assert.deepEqual(answer, { projectId: SAMPLE_PROJECT_ID, created: true });
	assert.deepEqual(counts(hub), [1, 4, 1]);
	const { specs, adrs, diagram, status } = project(hub, answer.projectId);
	assert.deepEqual([status, specs.length, adrs.map((adr) => adr.status)], ["active", 3, ["accepted", "proposed"]]);
	assert.deepEqual([diagram.nodes.length, diagram.edges.length, diagramProblem(diagram)], [5, 4, undefined]);
	assert.deepEqual(diagram.nodes.map(({ kind }) => kind).sort(), [...NODE_KINDS].sort());
	for (const name of TASK_COLUMNS) assert.equal(column(hub, name).length, 1, name);
	const undated = hub.snapshot.value.tasks.filter(({ startDate, dueDate }) => startDate === null && dueDate === null);
	assert.deepEqual(
		undated.map((task) => task.column),
		["backlog"],
	);
	const [sample] = hub.snapshot.value.devflows;
	assert.deepEqual(
		[sample?.projectId, sample?.preset, sample?.currentStage, sample?.gateStatus],
		[answer.projectId, "standard", "review", "awaiting_approval"],
	);
	assert.deepEqual(
		sample?.stages.map((stage) => stage.status),
		["passed", "passed", "passed", "active", "pending"],
	);
	assert.deepEqual(
		sample?.decisions.map(({ stage, action, actor }) => [stage, action, actor]),
		[["plan", "approve", "owner"]],
	);
	const kept = hub.snapshot.value;
	server = await server.restart(context);
	assert.deepEqual((await openHub()).hub.snapshot.value, kept);
});

it("T059 loads the sample once, however often it is asked, and again after it was removed", async () => {
	const { hub } = await openHub();
	const load = () => hub.loadSampleProject({}, context);
	const both = await Promise.all([load(), load()]);
	assert.deepEqual(both.map(({ created }) => created).sort(), [false, true]);
	const kept = hub.snapshot.value;
	assert.deepEqual(await load(), { projectId: SAMPLE_PROJECT_ID, created: false });
	assert.deepEqual(hub.snapshot.value, kept);
	assert.deepEqual(counts(hub), [1, 4, 1]);
	await hub.deleteProject({ projectId: SAMPLE_PROJECT_ID }, context);
	assert.deepEqual(counts(hub), [0, 0, 0]);
	assert.deepEqual(await load(), { projectId: SAMPLE_PROJECT_ID, created: true });
	assert.deepEqual(counts(hub), [1, 4, 1]);
});

it("T060 lets nobody but an owner load the sample, and gives agents no way to it", async () => {
	const ann = await server.client(await person(server, { name: "Ann" }, context), context);
	await refused(
		ann.get(WorkHubRemote, {}, context).then((hub) => hub.loadSampleProject({}, context)),
		"forbidden",
	);
	await refused(
		server.host.root(async (scope) => (await scope.get(WorkHubRemote, {})).loadSampleProject({}, scope), context),
		"forbidden",
	);
	const worker = await server.client({ kind: "worker", session: SESSION }, context);
	const held = await worker.get(WorkHubAgentRemote, { session: SESSION }, context);
	const ownersOnly = Object.keys(OWNER_METHODS);
	assert.ok(ownersOnly.includes("loadSampleProject"));
	assert.deepEqual(
		ownersOnly.filter((name) => name in held || name in SHARED_METHODS),
		[],
	);
	assert.deepEqual(counts((await openHub()).hub), [0, 0, 0]);
});

it("T075 serves the owner's hub and the agents' switches from a copy with its facets under src/", async () => {
	const root = await readdir(plugin);
	assert.deepEqual(
		root.filter((name) => /\.(?:tsx?|css)$/.test(name)),
		[],
	);
	const facets = ["server.ts", "web.tsx", "worker.ts"];
	assert.deepEqual((await readdir(join(plugin, "src"))).filter((name) => facets.includes(name)).sort(), facets);

	const { hub } = await openHub();
	const { projectId } = await hub.createProject({ title: "Search" }, context);
	await hub.createTask({ projectId, title: "Index" }, context);
	await hub.loadSampleProject({}, context);
	assert.deepEqual(counts(hub), [2, 5, 1]);
	assert.equal(project(hub, projectId).title, "Search");

	await server.host.root(
		async (scope) => {
			const { thing } = await scope.get(OneThing, { kind: WorkHubToolsKind.name });
			const held = await until(thing, (id) => id !== "", within("the tools", scope));
			const pi = await (await scope.get(Things, {})).pi({}, scope);
			const kind = await scope.get(WorkHubToolsKind.contract, { workspace: pi, thing: held as never });
			const { disabled } = kind;
			const edit = withTicks(kind, "edit");
			assert.ok(disabled && edit, "the owner may switch");
			assert.deepEqual(disabled.value, []);
			await edit.switchTool({ tool: "handoff", on: false }, scope);
			await until(disabled, (names) => names.length > 0, within("the switch", scope));
			assert.deepEqual(disabled.value, ["handoff"]);
		},
		context,
		{ principal: owner },
	);
	assert.deepEqual(server.errors, []);
});
