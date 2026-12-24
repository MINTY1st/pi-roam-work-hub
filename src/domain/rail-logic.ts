import type { DevflowRun, WorkHubSnapshot } from "../own.ts";
import { sortedRuns } from "./devflow-logic.ts";

export const RAIL_RUNS_LIMIT = 5;
export type RailRun = { readonly run: DevflowRun; readonly sessionId: string | null };

export function railRunsOf({ devflows }: Pick<WorkHubSnapshot, "tasks" | "devflows">): {
	rows: RailRun[];
	more: number;
} {
	const { urgent, underWay } = sortedRuns(devflows);
	const active = [...urgent, ...underWay];
	const rows = active.slice(0, RAIL_RUNS_LIMIT).map((run) => ({ run, sessionId: null }));
	return { rows, more: active.length - rows.length };
}
