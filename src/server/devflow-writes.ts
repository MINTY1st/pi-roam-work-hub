// Every write of a pipeline run, and the brief that starts a project whole. The rules of the stages and the gate are
// `devflow-logic.ts`'s.

import { query, uuidv7 } from "@earendil-works/pi-roam/v1";
import type { DevflowRunId } from "../contract.ts";
import { applyProgress, decideGate, firstStageOf, firstStages } from "../domain/devflow-logic.ts";
import { isHttpsUrl } from "../domain/domain.ts";
import {
	DEFAULT_PIPELINE_PRESET,
	type DevflowDraft,
	type DevflowProgress,
	type DevflowRun,
	type GateDecisionDraft,
	type HandoffAnswer,
	type HandoffDraft,
	LIMITS,
} from "../own.ts";
import {
	adrOf,
	all,
	assertGood,
	assertRoom,
	createProject,
	projectNamed,
	refuse,
	specOf,
	titleOf,
	type Write,
} from "./project-writes.ts";
import { DevflowRunsTable, runOf, runRow } from "./tables.ts";
import { addTasks, sessionProblem, taskNamed } from "./task-writes.ts";

function linksProblem({ prUrl, sessionId }: Pick<DevflowDraft, "prUrl" | "sessionId">): string | undefined {
	if (prUrl !== null && prUrl !== undefined && !isHttpsUrl(prUrl)) return "a PR link is an https:// URL";
	return sessionProblem(sessionId);
}

/** How far a run is that doesn't start at its first stage. */
type Reached = Partial<
	Pick<DevflowRun, "currentStage" | "gateStatus" | "testsPassed" | "testsTotal" | "stages" | "decisions">
>;

/** Adds a run at its first stage, or as far as `reached`. Its project was checked. */
export async function addRun(write: Write, draft: DevflowDraft, reached: Reached = {}): Promise<DevflowRunId> {
	const { transaction, tables, atMs } = write;
	const { preset = DEFAULT_PIPELINE_PRESET } = draft;
	assertGood(linksProblem(draft));
	assertRoom((await all(transaction.rows(tables.runs, query(DevflowRunsTable)))).length, LIMITS.devflows, "runs");
	const run: DevflowRun = {
		taskId: null,
		sessionId: null,
		branch: "",
		prUrl: null,
		...draft,
		runId: uuidv7() as DevflowRunId,
		title: titleOf(draft.title),
		preset,
		currentStage: firstStageOf(preset),
		gateStatus: "running",
		testsPassed: 0,
		testsTotal: 0,
		mustFixCount: 0,
		stages: firstStages(preset),
		decisions: [],
		...reached,
		createdAtMs: atMs,
		updatedAtMs: atMs,
	};
	transaction.put(tables.runs, runRow(run));
	return run.runId;
}

export async function createDevflow(write: Write, draft: DevflowDraft): Promise<{ runId: DevflowRunId }> {
	await projectNamed(write, draft.projectId);
	if (draft.taskId !== null && draft.taskId !== undefined) {
		const { projectId } = await taskNamed(write, draft.taskId);
		if (projectId !== draft.projectId) refuse(`the task ${draft.taskId} is another project's`);
	}
	return { runId: await addRun(write, draft) };
}

/** Writes what `change` makes of a run, which must exist; a text is why it makes nothing. */
async function changeRun(
	{ transaction, tables, atMs }: Write,
	runId: DevflowRunId,
	change: (run: DevflowRun) => DevflowRun | string,
): Promise<null> {
	const row = await transaction.get(tables.runs, { runId });
	if (row === undefined) return refuse(`there is no pipeline run ${runId}`);
	const run = change(runOf(row));
	if (typeof run === "string") return refuse(run);
	transaction.put(tables.runs, runRow({ ...run, updatedAtMs: atMs }));
	return null;
}

export async function updateDevflow(write: Write, { runId, ...progress }: DevflowProgress): Promise<null> {
	assertGood(linksProblem(progress));
	return changeRun(write, runId, (run) => {
		const next = applyProgress(run, progress);
		if (typeof next === "string") return next;
		const { title = run.title, branch = run.branch, sessionId = run.sessionId, prUrl = run.prUrl } = progress;
		return { ...next, title: titleOf(title), branch, sessionId, prUrl };
	});
}

export async function decideRunGate(write: Write, { runId, ...draft }: GateDecisionDraft): Promise<null> {
	return changeRun(write, runId, (run) => decideGate(run, draft, write.atMs));
}

export async function deleteDevflow({ transaction, tables }: Write, runId: DevflowRunId): Promise<null> {
	transaction.delete(tables.runs, { runId });
	return null;
}

/** A project with its specs, decisions, tasks and, when asked for, a run: all of it or, refused, nothing. */
export async function intakeHandoff(write: Write, draft: HandoffDraft): Promise<HandoffAnswer> {
	const { title, summary = "", background = "", priority = "medium", dueDate = null, sessionId = null } = draft;
	const { projectId } = await createProject(write, {
		title,
		briefId: draft.briefId ?? null,
		summary,
		background,
		specs: draft.specs.map((spec) => specOf(spec)),
		adrs: draft.adrs.map((adr) => adrOf(adr, write.atMs)),
	});
	const tasks = draft.tasks.map((task) => ({
		title: task.title,
		column: task.done === true ? ("done" as const) : ("backlog" as const),
		priority,
		dueDate,
		sessionId,
	}));
	const taskIds = await addTasks(write, projectId, tasks);
	const { devflow } = draft;
	const runId = devflow === undefined ? null : await addRun(write, { projectId, title, sessionId, ...devflow });
	return { projectId, taskIds, runId };
}
