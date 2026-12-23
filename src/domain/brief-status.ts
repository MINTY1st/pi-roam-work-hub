// What the server command `work-hub-status` answers: the one project a brief's ID names, in short. All pure.

import type { DevflowRun, Task, WorkHubSnapshot } from "../own.ts";

/** How many runs a status shows, those that changed last. */
const STATUS_MAX_RUNS = 5;

function countsOf(tasks: readonly Task[]) {
	const inColumn = (column: Task["column"]) => tasks.filter((task) => task.column === column).length;
	return {
		backlog: inColumn("backlog"),
		in_progress: inColumn("in_progress"),
		review: inColumn("review"),
		done: inColumn("done"),
	};
}

/** The last decision at a gate, without the ones before it. */
function lastDecisionOf({ decisions }: DevflowRun) {
	const last = decisions.at(-1);
	if (last === undefined) return null;
	const { action, stage, note, atMs } = last;
	return { action, stage, note, atMs };
}

/** Each part is named, so what a run gains later stays out until it is let in here. */
const runStatusOf = (run: DevflowRun) => ({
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
export function statusOf(snapshot: WorkHubSnapshot, { briefId }: { readonly briefId: string }) {
	const project = snapshot.projects.find((other) => other.briefId === briefId);
	if (project === undefined) return { version: 1, kind: "not-found", briefId } as const;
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
	} as const;
}
