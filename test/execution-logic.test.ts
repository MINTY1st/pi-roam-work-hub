// What a provider's reports make of a managed run, and what is asked of the provider next.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { TaskId } from "../src/contract.ts";
import {
	applyReport,
	type ExecutionReport,
	holdsPlace,
	nextOperation,
	providerStatusOf,
} from "../src/domain/execution-logic.ts";
import type { DevflowRun, ExecutionState } from "../src/own.ts";
import { aRun } from "./hub-data.ts";

const managed = (executionState: ExecutionState, more: Partial<DevflowRun> = {}): DevflowRun => ({
	...aRun(),
	managed: true,
	gateStatus: "running",
	executionState,
	...more,
});
const report = (phase: ExecutionReport["phase"], more: Partial<ExecutionReport> = {}): ExecutionReport => ({
	externalRunId: "external",
	phase,
	...more,
});

it("T126 opens a gate once for each version of what is to be approved", () => {
	const gate = applyReport(managed("running"), report("awaiting_approval", { artifactDigest: "v1" }));
	assert.deepEqual(
		[gate.executionState, gate.gateStatus, gate.gateRevision],
		["awaiting_approval", "awaiting_approval", 2],
	);
	assert.equal(applyReport(gate, report("awaiting_approval", { artifactDigest: "v1" })).gateRevision, 2);
	assert.equal(applyReport(gate, report("awaiting_approval", { artifactDigest: "v2" })).gateRevision, 3);
});

it("T126 lets a report neither resume a run sent back, nor one that is to stop", () => {
	assert.equal(applyReport(managed("changes_requested"), report("running")).executionState, "changes_requested");
	for (const phase of ["running", "awaiting_approval"] as const)
		assert.equal(applyReport(managed("stopping"), report(phase)).executionState, "stopping");
	for (const phase of ["completed", "stopped", "failed"] as const)
		assert.equal(applyReport(managed("stopping"), report(phase)).executionState, phase);
});

it("T126 takes of a report only what the hub may hold", () => {
	const wrong = { currentStage: "draft", prUrl: "javascript:alert(1)", testsPassed: 9, testsTotal: 4 } as const;
	const run = managed("running", { preset: "standard", currentStage: "plan" });
	const next = applyReport(run, report("running", { ...wrong, branch: "b".repeat(999), message: "x" }));
	assert.deepEqual([next.currentStage, next.prUrl, next.testsPassed, next.branch.length], ["plan", run.prUrl, 4, 200]);
	assert.equal(applyReport(run, report("failed", { message: "m".repeat(999) })).lastError?.length, 400);
});

it("T127 asks for a stop first, then for a decision, and for the oldest start once the place is free", () => {
	const first = managed("queued", { runId: "first" as never, taskId: "a" as TaskId, createdAtMs: 1 });
	const second = managed("queued", { runId: "second" as never, taskId: "b" as TaskId, createdAtMs: 2 });
	const operation = (hubRunId: string, kind: "start" | "approve_design" | "stop") => ({
		operationId: `${kind}-${hubRunId}`,
		hubRunId,
		kind,
	});
	const starts = [operation("second", "start"), operation("first", "start")];
	const asked = (operations: typeof starts, runs = [second, first]) => nextOperation(operations, runs)?.operationId;
	assert.equal(asked(starts), "start-first");
	assert.equal(asked(starts, [second, { ...first, createdAtMs: 2 }]), "start-first", "a tie goes by the task");
	const holding = managed("awaiting_approval", { runId: "holding" as never });
	assert.equal(asked(starts, [holding, second, first]), undefined);
	const decided = [...starts, operation("holding", "approve_design")];
	assert.equal(asked(decided, [holding, second, first]), "approve_design-holding");
	assert.equal(asked([...decided, operation("holding", "stop")], [holding, first]), "stop-holding");
});

it("T127 knows which runs hold the place, and who executes them", () => {
	const states = ["queued", "awaiting_provider", "running", "stopping", "stopped", "failed", "completed"] as const;
	assert.deepEqual(
		states.filter((state) => holdsPlace(managed(state))),
		["running", "stopping"],
	);
	const [one, two] = [
		{ id: "a", displayName: "A" },
		{ id: "b", displayName: "B" },
	] as const;
	assert.deepEqual(
		[[], [one], [one, two]].map((providers) => providerStatusOf(providers).state),
		["unconfigured", "connected", "conflict"],
	);
});
