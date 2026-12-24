// The agents' tools with an agent on a faux model: its scripts write the hub and the owner sees it, no script decides a
// gate, and the tools go with Work on This device and with their switches.

import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, until, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing, ServerCommands, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { type OperationId, WorkHubToolsKind } from "../src/contract.ts";
import type { BriefStatusFound } from "../src/domain/brief-status.ts";
import { type GateStatus, PIPELINE_PRESETS, WorkHubRemote } from "../src/own.ts";
import { TOOLS_DESCRIPTION, TOOLS_INSTRUCTIONS, workHubTools } from "../src/worker/agent-tools.ts";
import { pluginCopy } from "./plugin-copy.ts";

const WRITES = ["write_knowledge", "write_diagram", "manage_tasks", "update_devflow", "handoff"] as const;
const TOOLS = "tools.minty__work_hub__tools__";

let plugin: string;
let server: TestServer;
let harness: TestHarness;
let owner: PagePerson;

beforeEach(async () => {
	plugin = await pluginCopy();
	server = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(server, context);
	harness = await testHarness(server, { plugins: [plugin] }, context);
});

afterEach(async () => {
	try {
		await harness?.close(context);
	} finally {
		await server?.close(context);
		await rm(plugin, { recursive: true, force: true });
	}
});

/** Runs `code` as the agent's script; the text of what it came to. */
async function script(code: string): Promise<string> {
	harness.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await harness.ask("Go on.", context)).status, "done");
	const text = harness.results().at(-1)?.text;
	assert.ok(text !== undefined, "the script answered");
	return text;
}

/** The JSON a script returned. */
async function answer(code: string) {
	const text = await script(code);
	assert.ok(text.includes("{"), text);
	return JSON.parse(text.slice(text.indexOf("{")));
}

/** The owner's own page of the hub. */
async function ownersHub() {
	const hub = (await server.client(owner, context)).hold(WorkHubRemote, {}, context);
	await until(hub.snapshot, ({ version }) => version === 1, within("the hub", context));
	return hub;
}

const REQUIREMENTS = "Slow today\\n## Specs\\n- Fast: under 50 ms\\n## Tasks\\n- [ ] Index\\n- [x] Sketch";

it("T029 starts a project from notes and reads it back, and the owner sees it at once", async () => {
	const hub = await ownersHub();
	const { made, read } = await answer(
		`const made = await ${TOOLS}handoff({ title: "Search", requirements: "${REQUIREMENTS}" });
		const read = await ${TOOLS}read({ projectId: made.projectId });
		return { made, read };`,
	);
	assert.deepEqual([made.taskIds.length, made.runId], [2, null]);
	assert.deepEqual([read.project.title, read.project.background], ["Search", "Slow today"]);
	assert.deepEqual([read.project.specs[0]?.title, read.project.specs[0]?.detail], ["Fast", "under 50 ms"]);
	await until(hub.snapshot, ({ projects }) => projects.length === 1, within("the project", context));
	const { projects, tasks } = hub.snapshot.value;
	assert.equal(projects[0]?.projectId, made.projectId);
	assert.deepEqual(tasks.map(({ title, column }) => [title, column]).sort(), [
		["Index", "backlog"],
		["Sketch", "done"],
	]);
});

it("T078 hands a brief's ID on with the brief, and reads it back", async () => {
	const { refusal, made, read } = await answer(
		`const brief = { title: "Search", requirements: "${REQUIREMENTS}", pipelinePreset: "simple", briefId: "ABC-01" };
		try {
			const made = await ${TOOLS}handoff(brief);
			return { made, read: await ${TOOLS}read({ projectId: made.projectId }) };
		} catch (error) { return { refusal: String(error.message ?? error) }; }`,
	);
	assert.equal(refusal, undefined);
	assert.equal(read.project.briefId, "ABC-01");
	assert.deepEqual([made.taskIds.length, read.devflows.length], [2, 1]);
});

it("T082 gives agents no way to change a project's brief ID", async () => {
	const { refusal, project } = await answer(
		`const { projectId } = await ${TOOLS}handoff({ title: "Search", requirements: "- [ ] One", briefId: "ABC-01" });
		const change = { title: "Taken over", briefId: "ABC-02" };
		const refusal = await ${TOOLS}write_knowledge({ projectId, project: change }).then(() => "ok", () => "refused");
		await ${TOOLS}write_knowledge({ projectId, project: { summary: "Find things" }, specs: [{ title: "Fast" }] });
		return { refusal, project: (await ${TOOLS}read({ projectId })).project };`,
	);
	assert.equal(refusal, "refused");
	assert.deepEqual([project.briefId, project.title, project.summary], ["ABC-01", "Search", "Find things"]);
	assert.equal(project.specs[0]?.title, "Fast");
});

it("T088 lets agents write a plan of 2,000 characters into a stage, and no longer one", async () => {
	const { said, summary } = await answer(
		`const { projectId, runId } = await ${TOOLS}handoff({ title: "Search", requirements: "- [ ] One", pipelinePreset: "standard" });
		const report = (stageSummary) => ${TOOLS}update_devflow({ update: { runId, stageSummary } }).then(() => "ok", () => "refused");
		const said = [await report("x".repeat(2000)), await report("y".repeat(2001))];
		const { devflows } = await ${TOOLS}read({ projectId });
		return { said, summary: devflows[0].stages[0].summary.length };`,
	);
	assert.deepEqual([said, summary], [["ok", "refused"], 2000]);
});

it("T090 a brief goes from an agent's handoff to the owner's approval, and its status follows", async () => {
	const hub = await ownersHub();
	const { runId, refusal } = await answer(
		`const { runId } = await ${TOOLS}handoff({ title: "Search", requirements: "- [ ] One", pipelinePreset: "standard", briefId: "ABC-01" });
		await ${TOOLS}update_devflow({ update: { runId, stageSummary: "The plan", gateStatus: "awaiting_approval" } });
		const refusal = await ${TOOLS}update_devflow({ update: { runId, currentStage: "implement" } }).then(() => "ok", () => "refused");
		return { runId, refusal };`,
	);
	assert.equal(refusal, "refused");
	const commands = await server.host.registry(ServerCommands, context);
	/** The run as the command tells it, once that is what the owner's page shows. */
	const told = async (gateStatus: GateStatus) => {
		await until(hub.snapshot, ({ devflows }) => devflows[0]?.gateStatus === gateStatus, within(gateStatus, context));
		const command = commands.value.get("work-hub-status") ?? assert.fail("no command");
		const { runs } = (await command.run(context, { briefId: "ABC-01" })) as BriefStatusFound;
		const [shown] = hub.snapshot.value.devflows;
		const [run] = runs;
		assert.deepEqual(
			[run?.runId, run?.currentStage, run?.gateStatus, run?.stages],
			[shown?.runId, shown?.currentStage, shown?.gateStatus, shown?.stages],
		);
		return run;
	};
	const waiting = await told("awaiting_approval");
	assert.deepEqual([waiting?.currentStage, waiting?.stages[0]?.summary], ["plan", "The plan"]);
	assert.equal(waiting?.lastDecision, null);

	await hub.decideGate({ runId, stage: "plan", action: "approve", note: "Go" }, context);
	const approved = await told("approved");
	assert.equal(approved?.currentStage, "implement");
	const { atMs, ...decision } = approved?.lastDecision ?? assert.fail("no decision");
	assert.deepEqual(decision, { action: "approve", stage: "plan", note: "Go" });
	assert.equal(atMs, hub.snapshot.value.devflows[0]?.decisions[0]?.atMs);
});

it("T030 writes knowledge, a diagram and the board, linking the session it works in", async () => {
	const hub = await ownersHub();
	const { projectId } = await hub.createProject({ title: "Search" }, context);
	const { knowledge, tasks } = await answer(
		`const projectId = "${projectId}";
		const knowledge = await ${TOOLS}write_knowledge({ projectId, project: { summary: "Find things" },
			specs: [{ title: "Fast" }, { title: "Offline" }], adrs: [{ title: "Use SQLite", status: "accepted" }] });
		await ${TOOLS}write_knowledge({ projectId, removeSpecs: [knowledge.specIds[1]] });
		await ${TOOLS}write_diagram({ projectId, diagram: { title: "Flow", direction: "lr",
			nodes: [{ id: "page", label: "Page", subtitle: "", kind: "actor" }, { id: "index", label: "Index", subtitle: "", kind: "store" }],
			edges: [{ id: "asks", from: "page", to: "index", label: "asks" }] } });
		const tasks = await ${TOOLS}manage_tasks({ create: [{ projectId, title: "Index" }, { projectId, title: "Extra" }], linkCurrentSession: true });
		await ${TOOLS}manage_tasks({ update: [{ taskId: tasks.taskIds[0], column: "review" }], remove: [tasks.taskIds[1]] });
		return { knowledge, tasks };`,
	);
	await until(
		hub.snapshot,
		({ tasks: [task, extra] }) => task?.column === "review" && extra === undefined,
		within("the board", context),
	);
	const [project] = hub.snapshot.value.projects;
	assert.deepEqual([project?.summary, project?.specs.map(({ title }) => title)], ["Find things", ["Fast"]]);
	assert.deepEqual([project?.adrs[0]?.adrId, project?.adrs[0]?.status], [knowledge.adrIds[0], "accepted"]);
	assert.deepEqual([project?.diagram.nodes.length, project?.diagram.edges[0]?.label], [2, "asks"]);
	assert.deepEqual(
		hub.snapshot.value.tasks.map(({ taskId, sessionId }) => [taskId, sessionId]),
		[[tasks.taskIds[0], sessionOf(harness.workspace)]],
	);
});

it("T031 reports a devflow run up to its gate, and has no way through the gate", async () => {
	const hub = await ownersHub();
	const { projectId } = await hub.createProject({ title: "Search" }, context);
	const { runId, refusals, names } = await answer(
		`const { runId } = await ${TOOLS}update_devflow({ create: { projectId: "${projectId}", title: "Search", preset: "two_stage" } });
		await ${TOOLS}update_devflow({ update: { runId, testsPassed: 9, testsTotal: 10, mustFixCount: 1, gateStatus: "awaiting_approval" } });
		const refusals = {};
		const tries = { approved: { gateStatus: "approved" }, changes_requested: { gateStatus: "changes_requested" },
			completed: { gateStatus: "completed" }, running: { gateStatus: "running", currentStage: "implement" } };
		for (const [name, change] of Object.entries(tries)) {
			refusals[name] = await ${TOOLS}update_devflow({ update: { runId, ...change } }).then(() => "ok", () => "refused");
		}
		const names = Object.keys(tools).filter((name) => name.startsWith("minty__work_hub") && /gate|approve|decide/.test(name));
		return { runId, refusals, names };`,
	);
	assert.deepEqual(refusals, {
		approved: "refused",
		changes_requested: "refused",
		completed: "refused",
		running: "refused",
	});
	assert.deepEqual(names, []);
	await until(hub.snapshot, ({ summary }) => summary.pendingApprovalsCount === 1, within("the gate", context));
	const [run] = hub.snapshot.value.devflows;
	assert.deepEqual([run?.runId, run?.testsPassed, run?.testsTotal, run?.mustFixCount], [runId, 9, 10, 1]);
	assert.deepEqual([run?.currentStage, run?.gateStatus, run?.decisions], ["design", "awaiting_approval", []]);
});

it("T032 refuses reads and writes once the session's agents lose Work on This device", async () => {
	const hub = await ownersHub();
	const { projectId } = await hub.createProject({ title: "Search" }, context);
	const tries = `const outcome = (call) => call.then(() => "ok", (error) => String(error.message ?? error));
		return { read: await outcome(${TOOLS}read({})),
			write: await outcome(${TOOLS}manage_tasks({ create: [{ projectId: "${projectId}", title: "Index" }] })) };`;
	assert.deepEqual(await answer(tries), { read: "ok", write: "ok" });
	const party = { kind: "agent", session: sessionOf(harness.workspace) } as const;
	await server.host.root(
		async (scope) => {
			const { thing } = await scope.get(OneThing, { kind: ThisDevice.name });
			const device = await until(thing, (id) => id !== "", within("This device", scope));
			const here = await scope.get(Workspace, { workspace: harness.workspace });
			assert.ok(here.setRole, "the owner may share");
			await here.setRole({ party, role: "none", thing: device }, scope);
		},
		context,
		{ principal: owner },
	);
	const { read, write } = await answer(tries);
	assert.match(read, /Work on This device/);
	assert.match(write, /Work on This device/);
	assert.equal(hub.snapshot.value.tasks.length, 1);
});

it("T033 takes a tool from the agents while its switch is off, and leaves the others", async () => {
	const names = `return { names: Object.keys(tools).filter((name) => name.startsWith("minty__work_hub__tools__")).sort(),
		read: (await ${TOOLS}read({})).summary };`;
	const before = await answer(names);
	assert.ok(before.names.includes("minty__work_hub__tools__write_knowledge"));
	await server.host.root(
		async (scope) => {
			const { thing } = await scope.get(OneThing, { kind: WorkHubToolsKind.name });
			const held = await until(thing, (id) => id !== "", within("the tools", scope));
			const pi = await (await scope.get(Things, {})).pi({}, scope);
			const kind = await scope.get(WorkHubToolsKind.contract, { workspace: pi, thing: held as never });
			const edit = withTicks(kind, "edit");
			assert.ok(edit, "the owner may switch");
			for (const tool of WRITES) await edit.switchTool({ tool, on: false }, scope);
		},
		context,
		{ principal: owner },
	);
	const after = await answer(names);
	assert.deepEqual(
		before.names.filter((name: string) => !after.names.includes(name)),
		WRITES.map((tool) => `minty__work_hub__tools__${tool}`).sort(),
	);
	assert.equal(after.read.activeProjectsCount, 0);
});

it("T061 starts and reports runs of the preset it names, and keeps to that preset's stages", async () => {
	const hub = await ownersHub();
	const { projectId } = await hub.createProject({ title: "Search" }, context);
	const { runIds, refusals } = await answer(
		`const brief = (more) => ${TOOLS}handoff({ title: "Brief", requirements: "- [ ] One", ...more }).then(({ runId }) => runId);
		const create = (more) => ${TOOLS}update_devflow({ create: { projectId: "${projectId}", title: "Run", ...more } })
			.then(({ runId }) => runId);
		const runIds = {
			simple: await create({ preset: "simple" }), standard: await create({}), two_stage: await create({ preset: "two_stage" }),
			briefSimple: await brief({ pipelinePreset: "simple" }), briefStandard: await brief({ devflowBranch: "main" }),
			briefTwoStage: await brief({ pipelinePreset: "two_stage", devflowBranch: "main" }), briefNone: await brief({}) };
		const runId = runIds.simple;
		await ${TOOLS}update_devflow({ update: { runId, currentStage: "draft", stageSummary: "Written", gateStatus: "awaiting_approval" } });
		const refusals = {};
		const tries = { otherPreset: { currentStage: "plan" }, approved: { gateStatus: "approved" }, completed: { gateStatus: "completed" } };
		for (const [name, change] of Object.entries(tries))
			refusals[name] = await ${TOOLS}update_devflow({ update: { runId, ...change } }).then(() => "ok", () => "refused");
		refusals.unknown = await create({ preset: "waterfall" }).then(() => "ok", () => "refused");
		return { runIds, refusals };`,
	);
	assert.deepEqual(refusals, {
		otherPreset: "refused",
		approved: "refused",
		completed: "refused",
		unknown: "refused",
	});
	await until(hub.snapshot, ({ summary }) => summary.pendingApprovalsCount === 1, within("the gate", context));
	const runs = new Map(hub.snapshot.value.devflows.map((run) => [run.runId as string, run]));
	const presets = Object.entries(runIds).map(([name, id]) => [name, runs.get(String(id))?.preset]);
	assert.deepEqual(Object.fromEntries(presets), {
		simple: "simple",
		standard: "standard",
		two_stage: "two_stage",
		briefSimple: "simple",
		briefStandard: "standard",
		briefTwoStage: "two_stage",
		briefNone: undefined,
	});
	const reported = runs.get(runIds.simple);
	assert.deepEqual(
		[reported?.currentStage, reported?.gateStatus, reported?.stages[0]?.summary],
		["draft", "awaiting_approval", "Written"],
	);
});

it("T062 offers agents six tools, none of them the sample's or a gate's, and says so in short", async () => {
	const { names } = await answer(
		`return { names: Object.keys(tools).filter((name) => name.startsWith("minty__work_hub__")).sort() };`,
	);
	const own = workHubTools(sessionOf(harness.workspace));
	const ownNames = own.map(({ name }) => name).sort();
	assert.deepEqual(ownNames, ["read", ...WRITES].map((name) => `minty__work_hub__tools__${name}`).sort());
	for (const name of ownNames) assert.ok(names.includes(name), name);
	assert.deepEqual(
		names.filter((name: string) => /sample|gate|approve|decide/i.test(name)),
		[],
	);
	const said = own.map(({ description }) => description);
	for (const text of [TOOLS_DESCRIPTION, TOOLS_INSTRUCTIONS]) assert.ok(text.length < 400, text);
	for (const text of [TOOLS_DESCRIPTION, TOOLS_INSTRUCTIONS, ...said]) assert.doesNotMatch(text, /duet|design stage/i);
	assert.match(TOOLS_DESCRIPTION, /approval pipelines/);
	for (const preset of PIPELINE_PRESETS) assert.ok(TOOLS_INSTRUCTIONS.includes(preset), preset);
});

it("T124 keeps agents off a managed run and its task, and leaves them the rest", async () => {
	const hub = await ownersHub();
	const { projectId } = await hub.createProject({ title: "Search" }, context);
	const { taskId } = await hub.createTask({ projectId, title: "Index" }, context);
	const free = await hub.createTask({ projectId, title: "Free" }, context);
	const operationId = "operation-1" as OperationId;
	const { runId } = await hub.startManagedRun({ taskId, goal: "Up to the PR", operationId }, context);
	const tries = `
		const said = async (call) => call.then(() => "ok", (error) => /managed run/.test(error.message) ? "refused" : error.message);
		return {
			names: Object.keys(tools).filter((name) => name.startsWith("minty__work_hub") && /managed|stop|start|sync|gate/i.test(name)),
			run: await said(${TOOLS}update_devflow({ update: { runId: "${runId}", testsTotal: 9 } })),
			task: await said(${TOOLS}manage_tasks({ update: { taskId: "${taskId}", column: "done" } })),
			free: await said(${TOOLS}manage_tasks({ update: { taskId: "${free.taskId}", column: "done" } })),
			removed: await said(${TOOLS}manage_tasks({ remove: ["${taskId}"] })),
		};`;
	const refusedAll = { names: [], run: "refused", task: "refused", free: "ok", removed: "refused" };
	assert.deepEqual(await answer(tries), refusedAll);
	assert.equal(hub.snapshot.value.tasks.find((task) => task.taskId === taskId)?.column, "backlog");
	await hub.stopManagedRun({ runId, operationId: "operation-2" as OperationId }, context);
	assert.deepEqual(await answer(tries), { names: [], run: "refused", task: "ok", free: "ok", removed: "ok" });
});
