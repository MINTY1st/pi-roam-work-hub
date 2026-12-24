// A run's gate as a request in Pi Roam's own inbox: which one it is, what it says, and why it is over. All pure.

import type { RequestId } from "@earendil-works/pi-roam/v1";
import type { OperationId } from "../contract.ts";
import { type DevflowRun, type GateApprovalInput, type InboxCloseReason, LIMITS, type Project } from "../own.ts";

/** The gate a request was raised for. */
export type RaisedGate = Pick<GateApprovalInput, "stage" | "gateRevision" | "managed">;

const isAtGate = ({ gateStatus, managed, executionState }: DevflowRun): boolean =>
	gateStatus === "awaiting_approval" && (!managed || executionState === "awaiting_approval");

/** The one name of the gate `run` waits at, or undefined while it waits at none. */
export function gateKeyOf(run: DevflowRun): string | undefined {
	if (!isAtGate(run)) return undefined;
	return `${run.runId}:r${run.gateRevision}:d${run.decisions.length}:${run.currentStage}`;
}

/** What the request says of the gate. Stored texts have no bounds, a request's do. */
export function gateInputOf(run: DevflowRun, project: Pick<Project, "title"> | undefined): GateApprovalInput {
	const { runId, projectId, currentStage: stage, gateRevision, managed, mustFixCount } = run;
	const { summary = "" } = run.stages.find((entry) => entry.stage === stage) ?? {};
	return {
		runId,
		projectId,
		projectTitle: (project?.title ?? "").slice(0, LIMITS.title),
		runTitle: run.title.slice(0, LIMITS.title),
		stage,
		gateRevision,
		managed,
		mustFixCount,
		stageSummary: summary.slice(0, LIMITS.stageSummary),
		approvedGoal: run.approvedGoal?.slice(0, LIMITS.summary) ?? null,
		branch: run.branch.slice(0, LIMITS.branch),
	};
}

/** Whether `run` still waits at the gate that a request was raised for. */
export function isGateStillMatching(run: DevflowRun | undefined, gate: RaisedGate): boolean {
	if (run === undefined || !isAtGate(run) || run.currentStage !== gate.stage) return false;
	return !gate.managed || run.gateRevision === gate.gateRevision;
}

/** Why the request of a gate that waits no more is over, from what became of its run. */
export function closeReasonForRun(run: DevflowRun | undefined): InboxCloseReason {
	if (run === undefined) return "gone";
	const { executionState, gateStatus } = run;
	if (executionState === "stopped" || executionState === "stopping") return "stopped";
	if (gateStatus === "completed" || executionState === "completed") return "completed";
	return gateStatus === "awaiting_approval" ? "superseded" : "decided";
}

/** The operation of the decision that a request brings: the same however often it arrives. */
export const inboxDecisionOperationId = (kind: "answer" | "decline", requestId: RequestId): OperationId =>
	`inbox-${kind === "answer" ? "ans" : "dec"}-${requestId}` as OperationId;
