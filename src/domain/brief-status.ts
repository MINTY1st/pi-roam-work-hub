// What the server command `work-hub-status` answers: the one project a brief's ID names, in short. All pure.

import type { WorkHubSnapshot } from "../own.ts";

/** The project that came from the brief `briefId`, by exactly that ID; else only that there is none. */
export function statusOf(snapshot: WorkHubSnapshot, { briefId }: { readonly briefId: string }) {
	const project = snapshot.projects.find((other) => other.briefId === briefId);
	if (project === undefined) return { version: 1, kind: "not-found", briefId };
	const { projectId, title, status, updatedAtMs } = project;
	return {
		version: 1,
		kind: "found",
		briefId,
		project: { projectId, title, status, updatedAtMs },
		tasks: { backlog: 0, in_progress: 0, review: 0, done: 0 },
		runsTotal: 0,
		runs: [],
	};
}
