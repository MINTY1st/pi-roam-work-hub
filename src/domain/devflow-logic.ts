// A pipeline run's stages, as its preset has them, its approval gate and its numbers. Pure; an owner's decision is made here only.

import type {
	DevflowProgress,
	DevflowRun,
	DevflowStage,
	GateDecision,
	GateDecisionDraft,
	PipelinePreset,
	Project,
	StageKey,
	StageStatus,
	Task,
	WorkHubSummary,
} from "../own.ts";
import { DEFAULT_PIPELINE_PRESET, LIMITS, PRESET_STAGES } from "../own.ts";
import { markdownLine } from "./domain.ts";

/** What a run that no provider works on holds of a managed one's. */
export const NOT_MANAGED = {
	managed: false,
	attempt: 1,
	gateRevision: 1,
	executionState: "manual",
	dispatchId: null,
	externalRunId: null,
	approvedGoal: null,
	repoKey: null,
	baseBranch: null,
	ownerPersonId: null,
	artifactDigest: null,
	lastError: null,
	prSync: null,
} as const satisfies Partial<DevflowRun>;

/** Where a new run starts. */
export const firstStageOf = (preset: PipelinePreset): StageKey => PRESET_STAGES[preset][0];

/** The stages of a new run. */
export function firstStages(preset: PipelinePreset = DEFAULT_PIPELINE_PRESET): DevflowStage[] {
	return PRESET_STAGES[preset].map((stage, index) => ({
		stage,
		status: index === 0 ? "active" : "pending",
		summary: "",
	}));
}
function withStatus(stages: readonly DevflowStage[], changed: StageKey, status: StageStatus): DevflowStage[] {
	return stages.map((stage) => (stage.stage === changed ? { ...stage, status } : stage));
}

/** Why the run can't be at `stage`, or undefined: every preset has stages of its own. */
function presetProblem(preset: PipelinePreset, stage: StageKey): string | undefined {
	const order: readonly StageKey[] = PRESET_STAGES[preset];
	return order.includes(stage) ? undefined : `stage "${stage}" is not part of preset "${preset}"`;
}

/** Whether a provider may still be at work on the run: it holds its task, its project and the one place there is. */
export const isActiveManagedRun = ({ managed, executionState }: Pick<DevflowRun, "managed" | "executionState">) =>
	managed && !["completed", "stopped", "failed"].includes(executionState);

type GateDraft = Omit<GateDecisionDraft, "runId">;

/** Why a managed run's gate takes no decision now, or undefined. Its findings can't be overridden. */
function managedGateProblem(run: DevflowRun, draft: GateDraft): string | undefined {
	if (run.executionState !== "awaiting_approval" || run.gateStatus !== "awaiting_approval")
		return "this managed run waits for no decision";
	if (draft.gateRevision !== run.gateRevision) return `the gate is at revision ${run.gateRevision}: look at it again`;
	const isHeld = draft.action === "approve" && run.mustFixCount > 0;
	if (isHeld || draft.overrideMustFix === true)
		return `${run.mustFixCount} must-fix findings are left, and a managed run takes no override`;
	return undefined;
}

/** Why the gate takes no decision now, or undefined. */
function gateProblem(run: DevflowRun, draft: GateDraft): string | undefined {
	if (run.gateStatus === "completed") return "this run is completed";
	if (run.currentStage !== draft.stage) return `this run is at ${run.currentStage}, not ${draft.stage}`;
	const foreign = presetProblem(run.preset, run.currentStage);
	if (foreign !== undefined) return foreign;
	if (run.decisions.length >= LIMITS.decisions) return `a run holds at most ${LIMITS.decisions} decisions`;
	if (draft.action === "request_changes" && draft.note.trim() === "") return "requesting changes needs a reason";
	if (draft.action === "approve" && run.mustFixCount > 0 && draft.overrideMustFix !== true)
		return `${run.mustFixCount} must-fix findings are left: fix them, or override them`;
	return undefined;
}

/** Who decided, and the decision's ID, which a managed run's provider is told. */
interface DecisionMaker {
	readonly personId: string;
	readonly decisionId: string;
}

function decisionOf(run: DevflowRun, draft: GateDraft, atMs: number, by?: DecisionMaker): GateDecision {
	const { action, stage, operationId } = draft;
	return {
		action,
		stage,
		note: draft.note.trim(),
		actor: "owner",
		overrideMustFix: action === "approve" && run.mustFixCount > 0,
		atMs,
		...(run.managed ? { gateRevision: run.gateRevision } : {}),
		...(operationId === undefined ? {} : { operationId }),
		...(by === undefined ? {} : { decisionId: by.decisionId, actorPersonId: by.personId }),
	};
}

function sentBack(run: DevflowRun, stage: StageKey): DevflowRun {
	const stages = withStatus(run.stages, stage, "changes_requested");
	return { ...run, stages, gateStatus: "changes_requested" };
}

/** The run past `stage`. Only a managed run's provider says that it is completed. */
function approved(run: DevflowRun, stage: StageKey): DevflowRun {
	const passed = withStatus(run.stages, stage, "passed");
	const order = PRESET_STAGES[run.preset];
	const next = order[order.indexOf(stage) + 1];
	if (next === undefined) return { ...run, stages: passed, gateStatus: run.managed ? "approved" : "completed" };
	return { ...run, stages: withStatus(passed, next, "active"), currentStage: next, gateStatus: "approved" };
}

/**
 * The run after an owner's decision at its current stage, or why there is none. The same click sent again (its
 * `operationId`) gives back `run` itself.
 */
export function decideGate(run: DevflowRun, draft: GateDraft, atMs: number, by?: DecisionMaker): DevflowRun | string {
	const { operationId, action, stage } = draft;
	if (operationId !== undefined && run.decisions.some((decision) => decision.operationId === operationId)) return run;
	const problem = (run.managed ? managedGateProblem(run, draft) : undefined) ?? gateProblem(run, draft);
	if (problem !== undefined) return problem;
	const decisions = [...run.decisions, decisionOf(run, draft, atMs, by)];
	const next = { ...(action === "approve" ? approved(run, stage) : sentBack(run, stage)), decisions };
	if (!run.managed) return next;
	const executionState = action === "approve" ? "dispatching" : "changes_requested";
	return { ...next, executionState, gateRevision: run.gateRevision + 1 };
}

const isOver = ({ gateStatus, executionState }: Pick<DevflowRun, "gateStatus" | "executionState">): boolean =>
	gateStatus === "completed" || executionState === "stopped";

/** What needs attention, in numbers. A completed run's findings were overridden, so they count no more. */
export function summaryOf(
	projects: readonly Pick<Project, "status">[],
	tasks: readonly Pick<Task, "column">[],
	runs: readonly Pick<DevflowRun, "gateStatus" | "mustFixCount" | "executionState">[],
): WorkHubSummary {
	return {
		activeProjectsCount: projects.filter(({ status }) => status === "active").length,
		inProgressTasksCount: tasks.filter(({ column }) => column === "in_progress").length,
		pendingApprovalsCount: runs.filter(({ gateStatus }) => gateStatus === "awaiting_approval").length,
		mustFixRunsCount: runs.filter((run) => run.mustFixCount > 0 && !isOver(run)).length,
	};
}

type StageProgress = Pick<DevflowProgress, "currentStage" | "gateStatus">;

/** The first stage from the current one up to `target` that the owner returned and has not approved since. */
function returnedStage(run: DevflowRun, target: StageKey): StageKey | undefined {
	const order: readonly StageKey[] = PRESET_STAGES[run.preset];
	const between = order.slice(order.indexOf(run.currentStage), order.indexOf(target));
	return between.find(
		(stage) => run.decisions.findLast((decision) => decision.stage === stage)?.action === "request_changes",
	);
}

/** Why the run's stage or gate can't move so, or undefined. */
function moveProblem(run: DevflowRun, { currentStage, gateStatus }: StageProgress): string | undefined {
	const target = currentStage ?? run.currentStage;
	const isMoving = target !== run.currentStage;
	if (run.gateStatus === "completed" && (isMoving || gateStatus !== undefined)) return "this run is completed";
	if (run.gateStatus === "awaiting_approval" && (isMoving || gateStatus === "running"))
		return `${run.currentStage} waits for the owner's decision`;
	const returned = returnedStage(run, target);
	return returned === undefined ? undefined : `${returned} needs the owner's approval first`;
}

/** The stages with `target` active: those before it passed, those after it pending. */
function stagesAt({ preset, stages }: DevflowRun, target: StageKey): DevflowStage[] {
	const at = PRESET_STAGES[preset].indexOf(target);
	return stages.map((stage, index) => {
		if (index === at) return { ...stage, status: "active" };
		return { ...stage, status: index < at ? "passed" : "pending" };
	});
}

/** The run with its stage and gate moved. A run that is worked on again after a decision is running. */
function moveRun(run: DevflowRun, { currentStage, gateStatus }: StageProgress): DevflowRun {
	if (currentStage === undefined && gateStatus === undefined) return run;
	const target = currentStage ?? run.currentStage;
	const isSame = target === run.currentStage && gateStatus === undefined;
	if (isSame) return run;
	return { ...run, currentStage: target, stages: stagesAt(run, target), gateStatus: gateStatus ?? "running" };
}

/** The run after its worker reported progress, or why it can't be so. No progress decides a gate. */
export function applyProgress(run: DevflowRun, progress: Omit<DevflowProgress, "runId">): DevflowRun | string {
	const problem = presetProblem(run.preset, progress.currentStage ?? run.currentStage) ?? moveProblem(run, progress);
	if (problem !== undefined) return problem;
	const moved = moveRun(run, progress);
	const { stageSummary } = progress;
	const testsPassed = progress.testsPassed ?? run.testsPassed;
	const testsTotal = progress.testsTotal ?? run.testsTotal;
	if (testsPassed > testsTotal) return `${testsPassed} of ${testsTotal} tests can't have passed`;
	const stages =
		stageSummary === undefined
			? moved.stages
			: moved.stages.map((stage) =>
					stage.stage === moved.currentStage ? { ...stage, summary: stageSummary } : stage,
				);
	return { ...moved, stages, testsPassed, testsTotal, mustFixCount: progress.mustFixCount ?? run.mustFixCount };
}

/** Runs in the order an owner needs them: at the gate, sent back, failed, under way, over; the latest first in each. */
export function sortedRuns(runs: readonly DevflowRun[]) {
	const latest = runs.toSorted((left, right) => right.updatedAtMs - left.updatedAtMs);
	const at = (status: DevflowRun["gateStatus"]) =>
		latest.filter((run) => run.gateStatus === status && !isOver(run) && run.executionState !== "failed");
	const failed = latest.filter(({ executionState }) => executionState === "failed");
	const urgent = [...at("awaiting_approval"), ...at("changes_requested"), ...failed];
	const completed = latest.filter((run) => isOver(run));
	return { urgent, underWay: latest.filter((run) => !urgent.includes(run) && !isOver(run)), completed };
}

/** A run as Markdown, to paste into a chat or an issue. */
export function runStatus(run: DevflowRun, projectTitle: string): string {
	const lines = [
		`# ${markdownLine(run.title)}`,
		"",
		`- Project: ${markdownLine(projectTitle)}`,
		`- Pipeline: ${run.preset}`,
		`- Gate: ${run.gateStatus} at ${run.currentStage}`,
		`- Tests: ${run.testsPassed}/${run.testsTotal}`,
		`- Must-fix findings: ${run.mustFixCount}`,
	];
	if (run.branch !== "") lines.push(`- Branch: ${markdownLine(run.branch)}`);
	if (run.prUrl !== null) lines.push(`- Pull request: ${run.prUrl}`);
	lines.push("", "## Stages", "");
	for (const { stage, status, summary } of run.stages)
		lines.push(`- ${stage}: ${status}${summary === "" ? "" : ` (${markdownLine(summary)})`}`);
	if (run.decisions.length > 0) lines.push("", "## Decisions", "");
	for (const { atMs, action, stage, note } of run.decisions)
		lines.push(`- ${new Date(atMs).toISOString()} ${action} ${stage}${note === "" ? "" : `: ${markdownLine(note)}`}`);
	return `${lines.join("\n")}\n`;
}
