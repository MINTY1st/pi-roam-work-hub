import assert from "node:assert/strict";
import { test } from "node:test";
import type { DevflowRunId, OperationId, ProjectId } from "../src/contract.ts";
import {
	applyProgress,
	decideGate,
	firstStages,
	NOT_MANAGED,
	runStatus,
	sortedRuns,
	summaryOf,
} from "../src/domain/devflow-logic.ts";
import type { DevflowRun, PipelinePreset, StageStatus } from "../src/own.ts";
import { STAGE_KEYS } from "../src/own.ts";

const statuses = (run: Pick<DevflowRun, "stages">): StageStatus[] => run.stages.map(({ status }) => status);

const run = (change: Partial<DevflowRun> = {}): DevflowRun => ({
	runId: "run" as DevflowRunId,
	projectId: "project" as ProjectId,
	taskId: null,
	sessionId: null,
	title: "Build it",
	branch: "",
	prUrl: null,
	preset: "two_stage",
	currentStage: "design",
	gateStatus: "awaiting_approval",
	testsPassed: 0,
	testsTotal: 0,
	mustFixCount: 0,
	stages: firstStages("two_stage"),
	decisions: [],
	createdAtMs: 1,
	updatedAtMs: 1,
	...NOT_MANAGED,
	...change,
});
/** What `decideGate` answers, which must not be a refusal. */
function decided(...decision: Parameters<typeof decideGate>): DevflowRun {
	const answer = decideGate(...decision);
	if (typeof answer === "string") assert.fail(answer);
	return answer;
}

test("T009 a new two-stage run has the six stages in order, the first one active", () => {
	assert.deepEqual(
		firstStages("two_stage").map(({ stage }) => stage),
		["design", "implement", "verify", "stage1", "stage2", "pr"],
	);
	assert.deepEqual(statuses(run()), ["active", "pending", "pending", "pending", "pending", "pending"]);
	assert.ok(firstStages("two_stage").every(({ summary }) => summary === ""));
});

test("T010 approving passes the stage and starts the next one; approving the PR completes the run", () => {
	const before = run();
	const next = decided(before, { stage: "design", action: "approve", note: " Good ", overrideMustFix: false }, 7);
	assert.equal(next.currentStage, "implement");
	assert.equal(next.gateStatus, "approved");
	assert.deepEqual(statuses(next), ["passed", "active", "pending", "pending", "pending", "pending"]);
	assert.deepEqual(next.decisions, [
		{ action: "approve", stage: "design", note: "Good", actor: "owner", overrideMustFix: false, atMs: 7 },
	]);
	assert.deepEqual(before, run(), "the run it was given is unchanged");
	const last = decided(run({ currentStage: "pr" }), { stage: "pr", action: "approve", note: "" }, 8);
	assert.equal(last.gateStatus, "completed");
	assert.equal(last.currentStage, "pr");
	assert.equal(statuses(last)[5], "passed");
	assert.match(
		String(decideGate(next, { stage: "design", action: "approve", note: "" }, 9)),
		/at implement, not design/,
	);
	assert.match(String(decideGate(last, { stage: "pr", action: "approve", note: "" }, 9)), /completed/);
});

test("T011 must-fix findings hold an approval back unless the owner overrides them, which is logged", () => {
	const held = run({ mustFixCount: 2 });
	assert.match(String(decideGate(held, { stage: "design", action: "approve", note: "" }, 1)), /2 must-fix/);
	assert.match(
		String(decideGate(held, { stage: "design", action: "approve", note: "", overrideMustFix: false }, 1)),
		/2 must-fix/,
	);
	const next = decided(held, { stage: "design", action: "approve", note: "Known", overrideMustFix: true }, 5);
	assert.equal(next.gateStatus, "approved");
	assert.equal(next.decisions[0]?.overrideMustFix, true);
	const clean = decided(run(), { stage: "design", action: "approve", note: "", overrideMustFix: true }, 5);
	assert.equal(clean.decisions[0]?.overrideMustFix, false, "nothing was overridden");
});

test("T012 requesting changes needs a reason, returns the stage and is logged", () => {
	for (const note of ["", "  \n\t"])
		assert.match(String(decideGate(run(), { stage: "design", action: "request_changes", note }, 1)), /reason/);
	const waiting = run({ currentStage: "verify", mustFixCount: 3 });
	const next = decided(waiting, { stage: "verify", action: "request_changes", note: "Add a test" }, 9);
	assert.equal(next.gateStatus, "changes_requested");
	assert.equal(next.currentStage, "verify");
	assert.equal(statuses(next)[2], "changes_requested");
	assert.deepEqual(next.decisions, [
		{
			action: "request_changes",
			stage: "verify",
			note: "Add a test",
			actor: "owner",
			overrideMustFix: false,
			atMs: 9,
		},
	]);
	const full = run({ decisions: Array.from({ length: 50 }, () => next.decisions[0] ?? assert.fail()) });
	assert.match(String(decideGate(full, { stage: "design", action: "request_changes", note: "Once more" }, 1)), /50/);
});

test("T013 the summary counts the runs that wait for the owner and those with must-fix findings", () => {
	const runs = [
		run(),
		run({ mustFixCount: 4 }),
		run({ gateStatus: "running", mustFixCount: 1 }),
		run({ gateStatus: "changes_requested" }),
		run({ gateStatus: "completed", mustFixCount: 2 }),
	];
	const summary = summaryOf(
		[{ status: "active" }, { status: "paused" }],
		[{ column: "in_progress" }, { column: "done" }],
		runs,
	);
	assert.deepEqual(summary, {
		activeProjectsCount: 1,
		inProgressTasksCount: 1,
		pendingApprovalsCount: 2,
		mustFixRunsCount: 2,
	});
	assert.equal(summaryOf([], [], []).pendingApprovalsCount, 0);
});

const progressed = (...progress: Parameters<typeof applyProgress>): DevflowRun => {
	const answer = applyProgress(...progress);
	if (typeof answer === "string") assert.fail(answer);
	return answer;
};

test("T031 (rules) progress moves the stages and opens the gate, and never gets past a gate that waits", () => {
	const running = run({ gateStatus: "running" });
	const verify = progressed(running, {
		currentStage: "verify",
		stageSummary: "All green",
		testsPassed: 3,
		testsTotal: 4,
	});
	assert.deepEqual(statuses(verify), ["passed", "passed", "active", "pending", "pending", "pending"]);
	assert.equal(verify.stages[2]?.summary, "All green");
	assert.deepEqual([verify.testsPassed, verify.testsTotal], [3, 4]);
	const back = progressed(verify, { currentStage: "implement" });
	assert.deepEqual(statuses(back), ["passed", "active", "pending", "pending", "pending", "pending"]);
	assert.match(String(applyProgress(running, { testsPassed: 1 })), /1 of 0 tests/);

	const waiting = progressed(verify, { gateStatus: "awaiting_approval", mustFixCount: 1 });
	assert.equal(waiting.gateStatus, "awaiting_approval");
	assert.match(String(applyProgress(waiting, { currentStage: "stage1" })), /waits for the owner/);
	assert.match(String(applyProgress(waiting, { gateStatus: "running" })), /waits for the owner/);
	assert.equal(progressed(waiting, { mustFixCount: 0 }).mustFixCount, 0);

	const returned = decided(waiting, { stage: "verify", action: "request_changes", note: "Again" }, 2);
	const resumed = progressed(returned, { gateStatus: "running" });
	assert.equal(statuses(resumed)[2], "active");
	assert.match(String(applyProgress(resumed, { currentStage: "stage1" })), /verify needs the owner's approval/);
	const around = progressed(resumed, { currentStage: "design" });
	assert.match(String(applyProgress(around, { currentStage: "pr" })), /verify needs the owner's approval/);
	const approved = decided(
		progressed(resumed, { gateStatus: "awaiting_approval", mustFixCount: 0 }),
		{ stage: "verify", action: "approve", note: "" },
		3,
	);
	assert.equal(progressed(approved, { currentStage: "stage2" }).gateStatus, "running");
	const completed = run({ gateStatus: "completed", currentStage: "pr" });
	assert.match(String(applyProgress(completed, { currentStage: "design" })), /completed/);
});

const STAGES = {
	simple: ["draft", "review", "done"],
	standard: ["plan", "implement", "verify", "review", "pr"],
	two_stage: ["design", "implement", "verify", "stage1", "stage2", "pr"],
} as const;
const PRESETS = ["simple", "standard", "two_stage"] as const satisfies readonly PipelinePreset[];

test("T052 each preset starts with its own stages in order, the first one active; none named is standard", () => {
	for (const preset of PRESETS) {
		const expected = STAGES[preset].map((stage, index) => ({
			stage,
			status: index === 0 ? "active" : "pending",
			summary: "",
		}));
		assert.deepEqual(firstStages(preset), expected, preset);
	}
	assert.deepEqual(firstStages(), firstStages("standard"));
});

/** A run of `preset` at its first stage, waiting for the owner. */
const waitingOf = (preset: PipelinePreset, change: Partial<DevflowRun> = {}): DevflowRun =>
	run({ preset, currentStage: STAGES[preset][0], stages: firstStages(preset), ...change });

for (const preset of PRESETS)
	test(`T053 approvals take a ${preset} run stage by stage to its end, where it takes no more`, () => {
		let current = waitingOf(preset);
		const passed: string[] = [];
		for (const [index, stage] of STAGES[preset].entries()) {
			assert.equal(current.currentStage, stage);
			passed.push(stage);
			current = decided(current, { stage, action: "approve", note: "" }, index);
			const next = STAGES[preset][index + 1];
			assert.equal(current.gateStatus, next === undefined ? "completed" : "approved");
			assert.equal(current.currentStage, next ?? stage);
			assert.deepEqual(
				current.stages.map(({ status }) => status),
				STAGES[preset].map((_, at) => (at <= index ? "passed" : at === index + 1 ? "active" : "pending")),
			);
		}
		assert.deepEqual(
			current.decisions.map(({ stage }) => stage),
			passed,
		);
		const { currentStage: last } = current;
		assert.match(String(decideGate(current, { stage: last, action: "approve", note: "" }, 9)), /completed/);
		assert.match(String(applyProgress(current, { gateStatus: "running" })), /completed/);
		assert.match(String(applyProgress(current, { currentStage: STAGES[preset][0] })), /completed/);
	});

for (const preset of PRESETS)
	test(`T054 a ${preset} run's gate keeps its rules at every stage, and no stage sent back is passed by`, () => {
		const [first, second] = STAGES[preset];
		const last = STAGES[preset].at(-1) ?? assert.fail();
		for (const stage of STAGES[preset]) {
			const held = waitingOf(preset, { currentStage: stage, mustFixCount: 2 });
			assert.match(String(decideGate(held, { stage, action: "approve", note: "" }, 1)), /2 must-fix/);
			const overridden = decided(held, { stage, action: "approve", note: "Known", overrideMustFix: true }, 1);
			assert.equal(overridden.decisions[0]?.overrideMustFix, true);
			assert.match(String(decideGate(held, { stage, action: "request_changes", note: " " }, 1)), /reason/);
			const other = stage === first ? last : first;
			assert.match(String(decideGate(held, { stage: other, action: "approve", note: "" }, 1)), /this run is at/);
		}
		const returned = decided(waitingOf(preset), { stage: first, action: "request_changes", note: "Again" }, 2);
		assert.equal(returned.stages[0]?.status, "changes_requested");
		for (const target of [second, last])
			assert.match(
				String(applyProgress(returned, { currentStage: target })),
				new RegExp(`^${first} needs the owner's approval first$`),
			);
	});

/** Every stage of another preset that `preset` doesn't have. */
const foreignTo = (preset: PipelinePreset) =>
	STAGE_KEYS.filter((stage) => !STAGES[preset].some((own) => own === stage));

for (const preset of PRESETS)
	test(`T055 a ${preset} run takes no stage of another preset, and its Markdown names the preset`, () => {
		const current = waitingOf(preset, { gateStatus: "running" });
		assert.ok(foreignTo(preset).length > 0);
		for (const stage of foreignTo(preset)) {
			assert.equal(
				applyProgress(current, { currentStage: stage }),
				`stage "${stage}" is not part of preset "${preset}"`,
			);
			const broken = { ...waitingOf(preset), currentStage: stage };
			assert.match(String(decideGate(broken, { stage, action: "approve", note: "" }, 1)), /is not part of preset/);
		}
		assert.match(runStatus(current, "Demo"), new RegExp(`^- Pipeline: ${preset}$`, "m"));
	});

const managed = (change: Partial<DevflowRun> = {}): DevflowRun =>
	run({ managed: true, executionState: "awaiting_approval", gateRevision: 3, ...change });
const BY = { personId: "ann", decisionId: "decision" };
const click = (id: string) => ({ operationId: `operation-${id}` as OperationId });
const approval = { stage: "design", action: "approve", note: "", gateRevision: 3, ...click("1") } as const;

test("T116 a managed run's gate takes a decision only on the gate that waits, by its revision", () => {
	const { gateRevision: _seen, ...unseen } = approval;
	for (const draft of [unseen, { ...approval, gateRevision: 2 }, { ...approval, gateRevision: 4 }])
		assert.match(String(decideGate(managed(), draft, 5, BY)), /revision 3/);
	for (const executionState of ["queued", "running", "stopping", "stopped", "failed"] as const)
		assert.match(String(decideGate(managed({ executionState }), approval, 5, BY)), /waits for no decision/);
	assert.match(String(decideGate(managed({ gateStatus: "running" }), approval, 5, BY)), /waits for no decision/);
});

test("T116 an approval sends a managed run on, and one more is refused unless it is the same click", () => {
	const next = decided(managed(), { ...approval, note: " Go " }, 5, BY);
	assert.deepEqual(
		[next.executionState, next.gateStatus, next.currentStage, next.gateRevision],
		["dispatching", "approved", "implement", 4],
	);
	assert.deepEqual(next.decisions, [
		{
			action: "approve",
			stage: "design",
			note: "Go",
			actor: "owner",
			overrideMustFix: false,
			atMs: 5,
			gateRevision: 3,
			operationId: "operation-1",
			decisionId: "decision",
			actorPersonId: "ann",
		},
	]);
	assert.equal(decideGate(next, approval, 6, BY), next);
	assert.equal(typeof decideGate(next, { ...approval, ...click("2") }, 6, BY), "string");
	const last = managed({ currentStage: "pr" });
	const approved = decided(last, { ...approval, stage: "pr" }, 5, BY);
	assert.deepEqual([approved.gateStatus, approved.executionState], ["approved", "dispatching"]);
});

test("T116 a managed run is sent back with a reason, and nothing overrides its findings", () => {
	const back = { ...approval, action: "request_changes" } as const;
	assert.match(String(decideGate(managed(), back, 5, BY)), /needs a reason/);
	const next = decided(managed({ mustFixCount: 2 }), { ...back, note: "Smaller" }, 5, BY);
	assert.deepEqual(
		[next.executionState, next.gateStatus, next.currentStage, next.gateRevision],
		["changes_requested", "changes_requested", "design", 4],
	);
	for (const overrideMustFix of [undefined, false, true]) {
		const draft = { ...approval, ...(overrideMustFix === undefined ? {} : { overrideMustFix }) };
		assert.match(String(decideGate(managed({ mustFixCount: 2 }), draft, 5, BY)), /2 must-fix/);
	}
	assert.match(String(decideGate(managed(), { ...approval, overrideMustFix: true }, 5, BY)), /no override/);
});

test("T116 the inbox lists a managed run by its execution, and a finished one waits for nobody", () => {
	const at = (executionState: DevflowRun["executionState"], gateStatus: DevflowRun["gateStatus"] = "running") =>
		managed({ runId: executionState as string as DevflowRunId, executionState, gateStatus, mustFixCount: 1 });
	const runs = [
		at("queued"),
		at("awaiting_provider"),
		at("dispatching", "approved"),
		at("running"),
		at("awaiting_approval", "awaiting_approval"),
		at("changes_requested", "changes_requested"),
		at("stopping"),
		at("stopped"),
		at("completed", "completed"),
		at("failed"),
	];
	const { urgent, underWay, completed } = sortedRuns(runs);
	const ids = (of: readonly DevflowRun[]) => of.map(({ runId }) => runId);
	assert.deepEqual(ids(urgent), ["awaiting_approval", "changes_requested", "failed"]);
	assert.deepEqual(ids(underWay), ["queued", "awaiting_provider", "dispatching", "running", "stopping"]);
	assert.deepEqual(ids(completed), ["stopped", "completed"]);
	const { pendingApprovalsCount, mustFixRunsCount } = summaryOf([], [], runs);
	assert.deepEqual([pendingApprovalsCount, mustFixRunsCount], [1, 8]);
});
