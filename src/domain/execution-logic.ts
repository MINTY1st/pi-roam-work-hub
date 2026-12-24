// The rules of managed runs: what a provider's report makes of one, which of them hold the one place there is, and
// what is asked of the provider next.

import { int, nul, obj, oneOf, opt, type Static, str, union } from "@earendil-works/pi-roam/v1";
import {
	type DevflowRun,
	type DevflowStage,
	type ExecutionProviderStatus,
	type ExecutionState,
	LIMITS,
	PRESET_STAGES,
	StageKey,
	TASK_COLUMNS,
	type TaskColumn,
} from "../own.ts";
import { isHttpsUrl } from "./domain.ts";

const Count = opt(int({ min: 0, max: 1_000_000 }));

/** What a provider says of its run now, as the hub takes it. */
export const ExecutionReport = obj({
	externalRunId: str({ min: 1, max: LIMITS.id }),
	phase: oneOf("queued", "running", "awaiting_approval", "changes_requested", "completed", "stopped", "failed"),
	currentStage: opt(StageKey),
	stageSummary: opt(str()),
	branch: opt(str()),
	prUrl: opt(union([str(), nul()])),
	testsPassed: Count,
	testsTotal: Count,
	mustFixCount: Count,
	artifactDigest: opt(str({ max: LIMITS.url })),
	message: opt(str()),
});
export type ExecutionReport = Static<typeof ExecutionReport>;

type Executed = Pick<DevflowRun, "managed" | "executionState">;

const HOLDING: readonly ExecutionState[] = [
	"dispatching",
	"running",
	"awaiting_approval",
	"changes_requested",
	"stopping",
];
/** Whether the run holds the one place there is: the provider has it, or may have. */
export const holdsPlace = ({ managed, executionState }: Executed): boolean =>
	managed && HOLDING.includes(executionState);

/** Who executes managed runs, of all that are registered. */
export function providerStatusOf(
	providers: readonly { readonly id: string; readonly displayName: string }[],
): ExecutionProviderStatus {
	const [first] = providers;
	const providerCount = providers.length;
	if (first === undefined) return { state: "unconfigured", providerId: null, displayName: null, providerCount };
	if (providerCount > 1) return { state: "conflict", providerId: null, displayName: null, providerCount };
	return { state: "connected", providerId: first.id, displayName: first.displayName, providerCount };
}

/** A run that is over, or about to be: its gate waits for nobody any more. */
export function withoutGate(run: DevflowRun, executionState: "stopping" | "stopped" | "failed"): DevflowRun {
	const gateStatus = run.gateStatus === "awaiting_approval" ? "running" : run.gateStatus;
	return { ...run, executionState, gateStatus };
}

/** Whether a report shows the gate as it was before the owner's last decision, which the provider has not acted on. */
export function isBehind(run: DevflowRun, report: ExecutionReport): boolean {
	const last = run.decisions.at(-1);
	if (report.phase !== "awaiting_approval" || last === undefined) return false;
	if (report.artifactDigest === undefined || report.artifactDigest !== run.artifactDigest) return false;
	if (run.executionState === "changes_requested") return true;
	const isSameGate = last.stage === (report.currentStage ?? last.stage);
	return run.executionState === "running" && last.action === "approve" && isSameGate;
}

/** The run at the gate that the provider reports: another one than before when what is to be approved is. */
function atGate(run: DevflowRun, artifactDigest = run.artifactDigest): DevflowRun {
	const state = "awaiting_approval";
	const isKnown = run.executionState === state && artifactDigest === run.artifactDigest;
	const gateRevision = isKnown ? run.gateRevision : run.gateRevision + 1;
	return { ...run, executionState: state, gateStatus: state, gateRevision };
}

/** The run with its state as the report's phase makes it; a run that stops or was sent back does not run on. */
function atPhase(run: DevflowRun, { phase, message, artifactDigest }: ExecutionReport): DevflowRun {
	if (phase === "completed") return { ...run, executionState: "completed", gateStatus: "completed" };
	if (phase === "stopped") return withoutGate(run, "stopped");
	if (phase === "failed")
		return { ...withoutGate(run, "failed"), lastError: message ?? "the provider gave no reason" };
	if (run.executionState === "stopping") return run;
	if (phase === "awaiting_approval") return atGate(run, artifactDigest);
	if (run.executionState === "changes_requested" || phase === "changes_requested") return run;
	return { ...run, executionState: "running", gateStatus: "running" };
}

function stagesOf(run: DevflowRun, stageSummary: string | undefined): DevflowStage[] {
	const at = run.stages.findIndex(({ stage }) => stage === run.currentStage);
	const isOver = run.executionState === "completed";
	const current = run.executionState === "changes_requested" ? "changes_requested" : "active";
	return run.stages.map((stage, index) => {
		if (index < at || isOver) return { ...stage, status: "passed" };
		if (index > at) return { ...stage, status: "pending" };
		return { ...stage, status: current, summary: stageSummary ?? stage.summary };
	});
}

const isLink = (prUrl: string | null): boolean => prUrl === null || isHttpsUrl(prUrl);

/** What the report says beside its phase, as far as the hub may hold it. */
function facts(run: DevflowRun, report: ExecutionReport): Partial<DevflowRun> {
	const { currentStage = run.currentStage, branch = run.branch } = report;
	const order: readonly StageKey[] = PRESET_STAGES[run.preset];
	const prUrl = report.prUrl === undefined || !isLink(report.prUrl) ? run.prUrl : report.prUrl;
	const testsTotal = report.testsTotal ?? run.testsTotal;
	return {
		externalRunId: report.externalRunId,
		currentStage: order.includes(currentStage) ? currentStage : run.currentStage,
		prUrl,
		prSync: prUrl === run.prUrl ? run.prSync : null,
		branch: branch.slice(0, LIMITS.branch),
		testsTotal,
		testsPassed: Math.min(report.testsPassed ?? run.testsPassed, testsTotal),
		mustFixCount: report.mustFixCount ?? run.mustFixCount,
		artifactDigest: report.artifactDigest ?? run.artifactDigest,
		lastError: null,
	};
}

/** The run after a report. Only `decideGate` passes a gate: a report opens one, and names it anew each time. */
export function applyReport(run: DevflowRun, report: ExecutionReport): DevflowRun {
	if (isBehind(run, report)) return run;
	const next = { ...run, ...facts(run, report), ...pickPhase(run, report) };
	return { ...next, stages: stagesOf(next, report.stageSummary?.slice(0, LIMITS.stageSummary)) };
}

function pickPhase(run: DevflowRun, report: ExecutionReport): Partial<DevflowRun> {
	const { executionState, gateStatus, gateRevision, lastError } = atPhase({ ...run, lastError: null }, report);
	return { executionState, gateStatus, gateRevision, lastError: lastError?.slice(0, LIMITS.summary) ?? null };
}

interface Asked {
	readonly operationId: string;
	readonly hubRunId: string;
	readonly kind: "start" | "approve_design" | "request_changes" | "stop";
}

/** What to ask of the provider next: a stop, then a decision, then, while the place is free, the oldest start. */
export function nextOperation<Operation extends Asked>(
	operations: readonly Operation[],
	runs: readonly DevflowRun[],
): Operation | undefined {
	const control = operations.find(({ kind }) => kind === "stop") ?? operations.find(({ kind }) => kind !== "start");
	if (control !== undefined || runs.some(holdsPlace)) return control;
	const byAge = (left: DevflowRun, right: DevflowRun) =>
		left.createdAtMs - right.createdAtMs || ((left.taskId ?? "") < (right.taskId ?? "") ? -1 : 1);
	const starts = new Map(operations.map((operation) => [operation.hubRunId, operation]));
	const [first] = runs.filter(({ runId }) => starts.has(runId)).toSorted(byAge);
	return first && starts.get(first.runId);
}

type Moving = Pick<DevflowRun, "managed" | "executionState" | "currentStage">;

/** The column that fits how far the run is; undefined for one that did not start, came to nothing or is manual. */
function columnOf({ managed, executionState, currentStage }: Moving): TaskColumn | undefined {
	const isLeft = executionState === "awaiting_provider" || executionState === "stopped" || executionState === "failed";
	if (!managed || isLeft) return undefined;
	const isAtPr = currentStage === "pr" && (executionState === "running" || executionState === "awaiting_approval");
	return isAtPr || executionState === "completed" ? "review" : "in_progress";
}

/** The column that a managed run moves its task on to, or undefined to leave it: never back, and never to done. */
export function targetColumnForManagedRun(run: Moving, column: TaskColumn): TaskColumn | undefined {
	const target = columnOf(run);
	if (target === undefined || TASK_COLUMNS.indexOf(target) <= TASK_COLUMNS.indexOf(column)) return undefined;
	return target;
}
