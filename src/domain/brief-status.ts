// What the server command `work-hub-status` answers: the one project a brief's ID names, in short. All pure.

import type { DevflowRun, Task, WorkHubSnapshot } from "../own.ts";

function countsOf(tasks: readonly Task[]) {
	const inColumn = (column: Task["column"]) => tasks.filter((task) => task.column === column).length;
	return {
		backlog: inColumn("backlog"),
		in_progress: inColumn("in_progress"),
		review: inColumn("review"),
		done: inColumn("done"),
	};
}

const runStatusOf = ({ runId, title }: DevflowRun) => ({ runId, title });

/** The project that came from the brief `briefId`, by exactly that ID; else only that there is none. */
export function statusOf(snapshot: WorkHubSnapshot, { briefId }: { readonly briefId: string }) {
	const project = snapshot.projects.find((other) => other.briefId === briefId);
	if (project === undefined) return { version: 1, kind: "not-found", briefId } as const;
	const { projectId, title, status, updatedAtMs } = project;
	const runs = snapshot.devflows.filter((run) => run.projectId === projectId);
	return {
		version: 1,
		kind: "found",
		briefId,
		project: { projectId, title, status, updatedAtMs },
		tasks: countsOf(snapshot.tasks.filter((task) => task.projectId === projectId)),
		runsTotal: runs.length,
		runs: runs.map(runStatusOf),
	} as const;
}
