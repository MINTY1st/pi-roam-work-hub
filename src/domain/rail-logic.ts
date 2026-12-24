// Which runs the coding rail shows. All pure.

import type { DevflowRun, WorkHubSnapshot } from "../own.ts";
import { sortedRuns } from "./devflow-logic.ts";

export const RAIL_RUNS_LIMIT = 5;

export type RailRun = {
	readonly run: DevflowRun;
	/** The session to open: the run's own, else its task's; null without a valid one. */
	readonly sessionId: string | null;
};

/** The runs not over, those that need the owner first, and how many more there are than the rail has room for. */
export function railRunsOf({ devflows }: Pick<WorkHubSnapshot, "tasks" | "devflows">): {
	readonly rows: readonly RailRun[];
	readonly more: number;
} {
	const { urgent, underWay } = sortedRuns(devflows);
	const runs = [...urgent, ...underWay];
	const rows = runs.slice(0, RAIL_RUNS_LIMIT).map((run) => ({ run, sessionId: null }));
	return { rows, more: runs.length - rows.length };
}
