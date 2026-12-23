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

/** Why the gate takes no decision now, or undefined. */
function gateProblem(run: DevflowRun, draft: Omit<GateDecisionDraft, "runId">): string | undefined {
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

/** The run after an owner's decision at its current stage, or why there is none. */
export function decideGate(
	run: DevflowRun,
	draft: Omit<GateDecisionDraft, "runId">,
	atMs: number,
): DevflowRun | string {
	const problem = gateProblem(run, draft);
	if (problem !== undefined) return problem;
	const { action, stage } = draft;
	const decision: GateDecision = {
		action,
		stage,
		note: draft.note.trim(),
		actor: "owner",
		overrideMustFix: action === "approve" && run.mustFixCount > 0,
		atMs,
	};
	const decisions = [...run.decisions, decision];
	if (action === "request_changes") {
		const stages = withStatus(run.stages, stage, "changes_requested");
		return { ...run, stages, gateStatus: "changes_requested", decisions };
	}
	const passed = withStatus(run.stages, stage, "passed");
	const order = PRESET_STAGES[run.preset];
	const next = order[order.indexOf(stage) + 1];
	if (next === undefined) return { ...run, stages: passed, gateStatus: "completed", decisions };
	const stages = withStatus(passed, next, "active");
	return { ...run, stages, currentStage: next, gateStatus: "approved", decisions };
}

/** What needs attention, in numbers. A completed run's findings were overridden, so they count no more. */
export function summaryOf(
	projects: readonly Pick<Project, "status">[],
	tasks: readonly Pick<Task, "column">[],
	runs: readonly Pick<DevflowRun, "gateStatus" | "mustFixCount">[],
): WorkHubSummary {
	return {
		activeProjectsCount: projects.filter(({ status }) => status === "active").length,
		inProgressTasksCount: tasks.filter(({ column }) => column === "in_progress").length,
		pendingApprovalsCount: runs.filter(({ gateStatus }) => gateStatus === "awaiting_approval").length,
		mustFixRunsCount: runs.filter(({ gateStatus, mustFixCount }) => mustFixCount > 0 && gateStatus !== "completed")
			.length,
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

/** Runs in the order an owner needs them: at the gate, sent back, under way, done; the latest first in each. */
export function sortedRuns(runs: readonly DevflowRun[]) {
	const latest = runs.toSorted((left, right) => right.updatedAtMs - left.updatedAtMs);
	const at = (status: DevflowRun["gateStatus"]) => latest.filter(({ gateStatus }) => gateStatus === status);
	return {
		urgent: [...at("awaiting_approval"), ...at("changes_requested")],
		underWay: latest.filter(({ gateStatus }) => gateStatus === "running" || gateStatus === "approved"),
		completed: at("completed"),
	};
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
