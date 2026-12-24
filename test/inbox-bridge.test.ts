// The gates of the hub in Pi Roam's own inbox, on a real server: raised for the owner alone and once, decided there,
// and closed when the hub decided them first.

import assert from "node:assert/strict";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import {
	AllPeople,
	BACKGROUND_CONTEXT as context,
	Request,
	RequestInbox,
	sleep,
	until,
} from "@earendil-works/pi-roam/v1";
import {
	owner as machineOwner,
	type PagePerson,
	person,
	refused,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { DevflowRunId, OperationId } from "../src/contract.ts";
import {
	type DevflowRun,
	type GateApprovalAnswer,
	GateApprovalRequest,
	type InboxCloseReason,
	WorkHubRemote,
} from "../src/own.ts";
import { OWNER, Provider, withFile, withHub } from "./execution-kit.ts";
import { pluginCopy, providerPlugin } from "./plugin-copy.ts";

const PATIENCE_MS = 8_000;

/** The first answer of `probe` that is as `done` says; `what` says what was missed when none comes. */
async function eventually<Value>(
	what: string,
	probe: () => Value | Promise<Value>,
	done: (value: Value) => boolean,
): Promise<Value> {
	const deadline = Date.now() + PATIENCE_MS;
	let value = await probe();
	while (!done(value) && Date.now() < deadline) {
		await sleep(20, context);
		value = await probe();
	}
	assert.ok(done(value), `${what} never came: ${JSON.stringify(value)}`);
	return value;
}

let plugins: string[];
let server: TestServer;
let owner: PagePerson;

beforeEach(async () => {
	plugins = [await pluginCopy()];
	await startServer();
});

afterEach(async () => {
	await server?.close(context);
	for (const plugin of plugins) await rm(plugin, { recursive: true, force: true });
});

async function startServer(): Promise<void> {
	server = await testServer({ plugins }, context);
	owner = await machineOwner(server, context);
}

async function openHub(who = owner) {
	const hub = (await server.client(who, context)).hold(WorkHubRemote, {}, context);
	await until(hub.snapshot, ({ version }) => version === 1, within("the hub", context));
	return hub;
}
type Hub = Awaited<ReturnType<typeof openHub>>;

/** A run of the owner's own that waits at its first gate. */
async function waitingRun(hub: Hub, title = "Search"): Promise<DevflowRunId> {
	const { projectId } = await hub.createProject({ title }, context);
	const { runId } = await hub.createDevflow({ projectId, title: `${title} index` }, context);
	await hub.updateDevflow({ runId, gateStatus: "awaiting_approval", stageSummary: "Two tables" }, context);
	return runId;
}

/** The open requests that `who` has. */
async function inboxOf(who: PagePerson, closed = false) {
	const inbox = (await server.client(who, context)).hold(RequestInbox, {}, context);
	return (await inbox.page({ closed, limit: 100 }, context)).rows;
}

/** The open requests of `who`, once there are `count`. */
const raised = (count: number, who = owner) =>
	eventually(
		`${count} open requests`,
		() => inboxOf(who),
		(rows) => rows.length === count,
	);

/** The run with that ID, once the owner decided so often on it. */
async function decided(hub: Hub, runId: DevflowRunId, count: number): Promise<DevflowRun> {
	const find = () => hub.snapshot.value.devflows.find((run) => run.runId === runId);
	const run = await eventually(`decision ${count}`, find, (found) => found?.decisions.length === count);
	return run ?? assert.fail("no run");
}

it("T145 raises a gate that waits in the owner's inbox alone, and once across a restart", async () => {
	const ann = await person(server, { name: "Ann" }, context);
	const runId = await waitingRun(await openHub());
	const [request] = await raised(1);
	assert.equal(request?.type, GateApprovalRequest.name);
	const { runId: raisedFor, projectTitle, stageSummary, managed } = request?.input as Record<string, unknown>;
	assert.deepEqual([raisedFor, projectTitle, stageSummary, managed], [runId, "Search", "Two tables", false]);
	assert.equal(request?.asker, "Plugin"); // Pi Roam's word for a plugin that asks.
	assert.deepEqual(await inboxOf(ann), []);
	server = await server.restart(context);
	await waitingRun(await openHub(), "Login");
	const again = await raised(2);
	assert.equal(again.filter(({ request: id }) => id === request?.request).length, 1);
	assert.deepEqual(await inboxOf(ann), []);
	assert.deepEqual(server.errors, []);
});

const approval = { kind: "decision", action: "approve", note: "Fine" } as const;
const changes = { kind: "decision", action: "request_changes", note: "Smaller" } as const;

/** The one open request of `who`, as their page answers it. */
async function asked(who = owner) {
	const [{ request } = assert.fail("nothing raised")] = await raised(1, who);
	const { answer, decline } = await (await server.client(who, context)).get(Request, { request }, context);
	return {
		answer: (given: GateApprovalAnswer) => (answer ?? assert.fail("may not answer"))({ answer: given }, context),
		decline: (why?: string) => (decline ?? assert.fail("may not decline"))(why === undefined ? {} : { why }, context),
	};
}

it("T146 takes the decision that the owner makes in Pi Roam's inbox, and a decline as a send-back", async () => {
	const hub = await openHub();
	const runId = await waitingRun(hub);
	const waitAgain = () => hub.updateDevflow({ runId, gateStatus: "awaiting_approval" }, context);
	const first = await asked();
	await refused(first.answer({ ...changes, note: " " }), "invalid");
	await first.answer(approval);
	const approved = await decided(hub, runId, 1);
	assert.deepEqual([approved.gateStatus, approved.decisions[0]?.note], ["approved", "Fine"]);
	await waitAgain();
	await (await asked()).decline("Not now");
	const declined = await decided(hub, runId, 2);
	assert.deepEqual([declined.gateStatus, declined.decisions[1]?.note], ["changes_requested", "Not now"]);
	await waitAgain();
	await (await asked()).decline();
	const silent = await decided(hub, runId, 3);
	assert.match(silent.decisions[2]?.note ?? "", /inbox/);
	assert.deepEqual(server.errors, []);
});

/** How often the hub asks its provider: too seldom for a test, so its copy of the plugin asks sooner. */
const PACE = "const EVERY_MS = 15_000;";

/** A managed run of `who` at the gate that a provider opened, which reports `more` of it. */
async function managedGate({ more = {}, who = async () => owner } = {}) {
	await server.close(context);
	const [hubCopy = assert.fail("no plugin")] = plugins;
	const dispatcher = join(hubCopy, "src/server/execution-dispatcher.ts");
	const source = await readFile(dispatcher, "utf8");
	assert.ok(source.includes(PACE));
	await writeFile(dispatcher, source.replace(PACE, "const EVERY_MS = 50;"));
	plugins.push(await providerPlugin(hubCopy, more));
	await startServer();
	const starter = await who();
	const hub = await openHub(starter);
	const { projectId } = await hub.createProject({ title: "Search" }, context);
	const { taskId } = await hub.createTask({ projectId, title: "Index" }, context);
	const operationId = "operation-1" as OperationId;
	const { runId } = await hub.startManagedRun({ taskId, goal: "Up to the PR", operationId }, context);
	const calls = async () => (await readFile(join(plugins[1] ?? "", "calls"), "utf8")).trim().split("\n");
	const run = () => hub.snapshot.value.devflows.find((one) => one.runId === runId) ?? assert.fail("no run");
	const report = (next: object) => writeFile(join(plugins[1] ?? "", "report"), JSON.stringify(next));
	return { hub, runId, run, report, calls, request: await asked(starter) };
}
const quiet = () => sleep(400, context);

for (const [method, name, decide] of [
	["approveDesign", "an approval", ({ answer }) => answer(approval)],
	["requestChanges", "a send-back", ({ answer }) => answer(changes)],
	["requestChanges", "a decline", ({ decline }) => decline("Smaller")],
] as readonly [string, string, (request: Awaited<ReturnType<typeof asked>>) => Promise<unknown>][])
	it(`T146 brings ${name} of a managed run to its provider exactly once`, async () => {
		const { calls, run, request } = await managedGate();
		await decide(request);
		await eventually(method, calls, (made) => made.includes(method));
		server = await server.restart(context);
		await quiet();
		assert.deepEqual(await calls(), ["start", method]);
		assert.equal(run().decisions.length, 1);
		assert.deepEqual(server.errors, []);
	});

it("T146 drops an answer that comes after the hub's own decision", async () => {
	const { hub, runId, run, calls, request } = await managedGate();
	const { currentStage: stage, gateRevision } = run();
	const operationId = "operation-2" as OperationId;
	await hub.decideGate(
		{ runId, stage, gateRevision, operationId, action: "request_changes", note: "Smaller" },
		context,
	);
	await request.answer(approval);
	await eventually("requestChanges", calls, (made) => made.length > 1);
	await quiet();
	assert.deepEqual(await calls(), ["start", "requestChanges"]);
	assert.deepEqual(
		run().decisions.map(({ action }) => action),
		["request_changes"],
	);
	assert.deepEqual(server.errors, []);
});

it("T146 approves no run over its must-fix findings, also those found since", async () => {
	const { calls, run, request } = await managedGate({ more: { mustFixCount: 2 } });
	await refused(request.answer({ ...approval, overrideMustFix: true }), "invalid");
	assert.deepEqual([await calls(), run().decisions], [["start"], []]);
	await request.decline("Fix them");
	await eventually("requestChanges", calls, (made) => made.length > 1);
	const hub = await openHub();
	const runId = await waitingRun(hub, "Login");
	const manual = await asked();
	await hub.updateDevflow({ runId, mustFixCount: 1 }, context);
	await manual.answer(approval);
	await quiet();
	assert.deepEqual(hub.snapshot.value.devflows.find((one) => one.runId === runId)?.decisions, []);
	assert.deepEqual(server.errors, []);
});

it("T146 takes no decision of someone who is an owner no more", async () => {
	const setOwner = async (who: PagePerson, isOwner: boolean) =>
		(await (await server.client(owner, context)).get(AllPeople, {}, context)).setOwner(
			{ person: who.person, owner: isOwner },
			context,
		);
	let ann = owner;
	const { runId, report, calls, request } = await managedGate({
		who: async () => {
			ann = await person(server, { name: "Ann" }, context);
			await setOwner(ann, true);
			return ann;
		},
	});
	assert.deepEqual(await inboxOf(owner), [], "asked of the owner who started the run");
	await setOwner(ann, false);
	await refused(request.answer(approval), "forbidden");
	await quiet();
	const mine = await openHub();
	const run = mine.snapshot.value.devflows.find((one) => one.runId === runId);
	assert.deepEqual([await calls(), run?.decisions], [["start"], []]);
	await report({ artifactDigest: "second" });
	const [next] = await raised(1);
	assert.equal((next?.input as { runId?: string }).runId, runId, "the next gate is asked of who is an owner");
	assert.deepEqual(server.errors, []);
});

/** The one request that waits to be closed for `reason`, closed as an owner's page does, which decides nothing. */
async function closedFor(hub: Hub, reason: InboxCloseReason): Promise<void> {
	const [row] = await raised(1);
	const closing = () => hub.closingInboxRequests.value;
	await eventually(`closing: ${reason}`, closing, (rows) => rows.length > 0);
	assert.deepEqual(closing(), [{ requestId: row?.request, reason }]);
	const decisions = () => hub.snapshot.value.devflows.map((run) => run.decisions);
	const before = decisions();
	await (await asked()).answer({ kind: "synced", reason });
	await eventually("settled", closing, (rows) => rows.length === 0);
	await raised(0);
	assert.deepEqual(decisions(), before);
}

it("T147 closes the request of a gate that the hub is done with, and decides nothing by it", async () => {
	const hub = await openHub();
	const gate = async () => {
		const runId = await waitingRun(hub);
		await raised(1);
		const decide = (action: "approve" | "request_changes") =>
			hub.decideGate({ runId, stage: "plan", action, note: "Seen" }, context);
		return { runId, decide };
	};
	await (await gate()).decide("request_changes");
	await closedFor(hub, "decided");
	const { runId: last, decide } = await gate();
	await decide("approve");
	await closedFor(hub, "decided");
	await hub.updateDevflow({ runId: last, currentStage: "pr", gateStatus: "running" }, context);
	await hub.updateDevflow({ runId: last, gateStatus: "awaiting_approval" }, context);
	await raised(1);
	await hub.decideGate({ runId: last, stage: "pr", action: "approve", note: "" }, context);
	await closedFor(hub, "completed");
	await hub.deleteDevflow({ runId: (await gate()).runId }, context);
	await closedFor(hub, "gone");
	assert.deepEqual(server.errors, []);
});

it("T147 closes the request of a managed run's gate that a newer one replaced, and of a run that was stopped", async () => {
	const { hub, runId, report, calls } = await managedGate();
	const [old] = await raised(1);
	await report({ artifactDigest: "second" });
	const both = await raised(2);
	assert.deepEqual(
		await eventually(
			"superseded",
			() => hub.closingInboxRequests.value,
			(rows) => rows.length > 0,
		),
		[{ requestId: old?.request, reason: "superseded" }],
	);
	const page = await server.client(owner, context);
	const { answer } = await page.get(Request, { request: old?.request ?? assert.fail("no request") }, context);
	await answer?.({ answer: { kind: "synced", reason: "superseded" } }, context);
	assert.deepEqual(
		(await raised(1)).map(({ request }) => request),
		both.map(({ request }) => request).filter((request) => request !== old?.request),
	);
	await hub.stopManagedRun({ runId, operationId: "operation-3" as OperationId, reason: "Enough" }, context);
	await closedFor(hub, "stopped");
	assert.deepEqual(await calls(), ["start", "stop"]);
	assert.deepEqual(server.errors, []);
});

it("T147 decides and stops as ever where Pi Roam's things are not there", () =>
	withFile((path) => {
		const provider = new Provider();
		return withHub(path, [provider], async ({ store, task, start, shows }) => {
			const run = await start(await task("Search"), "operation-1");
			await shows(run.runId, ({ executionState }) => executionState === "running");
			provider.reports.set(run.dispatchId ?? "", { phase: "awaiting_approval", artifactDigest: "v1" });
			await shows(run.runId, ({ gateStatus }) => gateStatus === "awaiting_approval");
			await quiet();
			assert.deepEqual(store.closingInboxRequests.value, []);
			const draft = { runId: run.runId, operationId: "operation-2" as OperationId };
			await store.stopManagedRun({ personId: OWNER, draft }, context);
			await shows(run.runId, ({ executionState }) => executionState === "stopped");
		});
	}));
