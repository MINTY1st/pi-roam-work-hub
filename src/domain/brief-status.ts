// What the server command `work-hub-status` answers: the one project a brief's ID names, in short. All pure.

import { checkValue, invalid, obj, type Static } from "@earendil-works/pi-roam/v1";
import {
	BriefId,
	type DevflowRun,
	type DevflowStage,
	type GateDecision,
	type Project,
	type Task,
	type TaskColumn,
	type WorkHubSnapshot,
} from "../own.ts";

/** What the command is asked with: a brief's ID and nothing else. */
const StatusArgs = obj({ briefId: BriefId });
type StatusArgs = Static<typeof StatusArgs>;

/** `given` as `StatusArgs` says, refused otherwise (a trust boundary: the socket's arguments). */
export function checkedStatusArgs(given: unknown): StatusArgs {
	const wrong = checkValue(StatusArgs, given);
	if (wrong !== undefined) throw invalid("args", `work-hub-status: ${wrong}`);
	// Checked against `StatusArgs` just now.
	return given as StatusArgs;
}

// The answer crosses the socket as JSON, so these are types, which `JsonValue` takes, and no interfaces.
export type BriefStatusDecision = Pick<GateDecision, "action" | "stage" | "note" | "atMs">;
export type BriefStatusRun = Pick<
	DevflowRun,
	"runId" | "title" | "preset" | "currentStage" | "gateStatus" | "mustFixCount" | "branch" | "prUrl" | "updatedAtMs"
> & {
	stages: DevflowStage[];
	tests: { passed: number; total: number };
	lastDecision: BriefStatusDecision | null;
};
export type BriefStatusFound = {
	version: 1;
	kind: "found";
	briefId: string;
	project: Pick<Project, "projectId" | "title" | "status" | "updatedAtMs">;
	tasks: Record<TaskColumn, number>;
	/** How many runs there are; `runs` holds the newest of them. */
	runsTotal: number;
	runs: BriefStatusRun[];
};
export type BriefStatusNotFound = { version: 1; kind: "not-found"; briefId: string };
export type BriefStatusAnswer = BriefStatusFound | BriefStatusNotFound;

/** How many runs a status shows, those that changed last. */
const STATUS_MAX_RUNS = 5;

function countsOf(tasks: readonly Task[]): Record<TaskColumn, number> {
	const inColumn = (column: TaskColumn) => tasks.filter((task) => task.column === column).length;
	return {
		backlog: inColumn("backlog"),
		in_progress: inColumn("in_progress"),
		review: inColumn("review"),
		done: inColumn("done"),
	};
}

/** The last decision at a gate, without the ones before it. */
function lastDecisionOf({ decisions }: DevflowRun): BriefStatusDecision | null {
	const last = decisions.at(-1);
	if (last === undefined) return null;
	const { action, stage, note, atMs } = last;
	return { action, stage, note, atMs };
}

/** Each part is named, so what a run gains later stays out until it is let in here. */
const runStatusOf = (run: DevflowRun): BriefStatusRun => ({
	runId: run.runId,
	title: run.title,
	preset: run.preset,
	currentStage: run.currentStage,
	gateStatus: run.gateStatus,
	stages: run.stages.map(({ stage, status, summary }) => ({ stage, status, summary })),
	tests: { passed: run.testsPassed, total: run.testsTotal },
	mustFixCount: run.mustFixCount,
	branch: run.branch,
	prUrl: run.prUrl,
	lastDecision: lastDecisionOf(run),
	updatedAtMs: run.updatedAtMs,
});

/** The project that came from the brief `briefId`, by exactly that ID; else only that there is none. */
export function statusOf(snapshot: WorkHubSnapshot, { briefId }: StatusArgs): BriefStatusAnswer {
	const project = snapshot.projects.find((other) => other.briefId === briefId);
	if (project === undefined) return { version: 1, kind: "not-found", briefId };
	const { projectId, title, status, updatedAtMs } = project;
	const runs = snapshot.devflows.filter((run) => run.projectId === projectId);
	const newest = runs.toSorted((left, right) => right.updatedAtMs - left.updatedAtMs).slice(0, STATUS_MAX_RUNS);
	return {
		version: 1,
		kind: "found",
		briefId,
		project: { projectId, title, status, updatedAtMs },
		tasks: countsOf(snapshot.tasks.filter((task) => task.projectId === projectId)),
		runsTotal: runs.length,
		runs: newest.map(runStatusOf),
	};
}
