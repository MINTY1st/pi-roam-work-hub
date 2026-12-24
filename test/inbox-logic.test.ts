// A run's gate as a request in Pi Roam's own inbox.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { RequestId } from "@earendil-works/pi-roam/v1";
import type { DevflowRunId } from "../src/contract.ts";
import {
	closeReasonForRun,
	gateInputOf,
	gateKeyOf,
	inboxDecisionOperationId,
	isGateStillMatching,
} from "../src/domain/inbox-logic.ts";
import { type DevflowRun, EXECUTION_STATES, LIMITS } from "../src/own.ts";
import { aProject, aRun, PROJECT, RUN } from "./hub-data.ts";

const manualGate = (more: Partial<DevflowRun> = {}) => aRun({ gateStatus: "awaiting_approval", ...more });
const managedGate = (more: Partial<DevflowRun> = {}) =>
	manualGate({ managed: true, executionState: "awaiting_approval", gateRevision: 4, ...more });
const approval = {
	action: "approve",
	stage: "design",
	note: "",
	actor: "owner",
	overrideMustFix: false,
	atMs: 1,
} as const;

it("T142 names a gate the same each time, and a later gate of the same run anew", () => {
	assert.equal(gateKeyOf(managedGate()), "run-1:r4:d0:design");
	assert.equal(gateKeyOf(managedGate()), gateKeyOf(managedGate({ title: "Renamed" })));
	const later = [
		managedGate({ gateRevision: 5 }),
		managedGate({ currentStage: "pr" }),
		managedGate({ decisions: [approval] }),
		managedGate({ runId: "run-2" as DevflowRunId }),
	];
	assert.equal(new Set([managedGate(), ...later].map(gateKeyOf)).size, 5);
});

it("T142 names no gate of a run that waits for no approval", () => {
	for (const gateStatus of ["running", "changes_requested", "completed"] as const)
		assert.equal(gateKeyOf(aRun({ gateStatus })), undefined, gateStatus);
	for (const executionState of EXECUTION_STATES)
		if (executionState !== "awaiting_approval")
			assert.equal(gateKeyOf(managedGate({ executionState })), undefined, executionState);
});

it("T142 says of a gate what an owner decides it by, within what a request may hold", () => {
	const summary = "Two tables";
	const run = managedGate({ mustFixCount: 2, approvedGoal: "Up to the PR" });
	const input = gateInputOf({ ...run, stages: [{ stage: "design", status: "active", summary }] }, aProject());
	assert.deepEqual(input, {
		runId: RUN,
		projectId: PROJECT,
		projectTitle: "Search revamp",
		runTitle: "Index rebuild",
		stage: "design",
		gateRevision: 4,
		managed: true,
		mustFixCount: 2,
		stageSummary: summary,
		approvedGoal: "Up to the PR",
		branch: "devflow/index",
	});
	const long = managedGate({ title: "x".repeat(LIMITS.title + 1), stages: [] });
	const bounded = gateInputOf(long, undefined);
	assert.deepEqual([bounded.runTitle.length, bounded.projectTitle, bounded.stageSummary], [LIMITS.title, "", ""]);
});

it("T142 knows whether the gate a request asked about is the one that waits now", () => {
	const managed = { stage: "design", gateRevision: 4, managed: true } as const;
	assert.equal(isGateStillMatching(managedGate(), managed), true);
	assert.equal(isGateStillMatching(managedGate({ gateRevision: 5 }), managed), false);
	assert.equal(isGateStillMatching(managedGate({ currentStage: "pr" }), managed), false);
	assert.equal(isGateStillMatching(managedGate({ executionState: "stopping" }), managed), false);
	assert.equal(isGateStillMatching(undefined, managed), false);
	const manual = { stage: "design", gateRevision: 1, managed: false } as const;
	assert.equal(isGateStillMatching(manualGate(), manual), true);
	assert.equal(isGateStillMatching(manualGate({ currentStage: "pr" }), manual), false);
	assert.equal(isGateStillMatching(aRun(), manual), false);
});

it("T142 says why a gate's request has nothing left to ask", () => {
	assert.equal(closeReasonForRun(undefined), "gone");
	for (const executionState of ["stopping", "stopped"] as const)
		assert.equal(closeReasonForRun(aRun({ managed: true, executionState })), "stopped");
	assert.equal(closeReasonForRun(aRun({ gateStatus: "completed" })), "completed");
	assert.equal(closeReasonForRun(aRun({ managed: true, executionState: "completed" })), "completed");
	assert.equal(closeReasonForRun(managedGate()), "superseded");
	assert.equal(closeReasonForRun(aRun({ managed: true, executionState: "dispatching" })), "decided");
	assert.equal(closeReasonForRun(aRun({ gateStatus: "changes_requested" })), "decided");
});

it("T142 names the decision that a request brings after the request, as an operation's ID may be", () => {
	const request = "0192f0c1-7a2b-7000-8000-00000000000a" as RequestId;
	const names = [inboxDecisionOperationId("answer", request), inboxDecisionOperationId("decline", request)];
	assert.deepEqual(names, [`inbox-ans-${request}`, `inbox-dec-${request}`]);
	for (const name of names) assert.match(name, /^[A-Za-z0-9][A-Za-z0-9._-]{7,127}$/);
});
