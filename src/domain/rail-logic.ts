import type { DevflowRun, WorkHubSnapshot } from "../own.ts";
import { sortedRuns } from "./devflow-logic.ts";
import { isSessionId } from "./domain.ts";

export const RAIL_RUNS_LIMIT = 5;
export type RailRun = { readonly run: DevflowRun; readonly sessionId: string | null };

export function railRunsOf({ devflows, tasks }: Pick<WorkHubSnapshot, "tasks" | "devflows">): {
	rows: RailRun[];
	more: number;
} {
	const { urgent, underWay } = sortedRuns(devflows);
	const active = [...urgent, ...underWay];
	const rows = active.slice(0, RAIL_RUNS_LIMIT).map((run) => {
		const sessionId = run.sessionId ?? tasks.find(({ taskId }) => taskId === run.taskId)?.sessionId;
		return { run, sessionId: sessionId && isSessionId(sessionId) ? sessionId : null };
	});
	return { rows, more: active.length - rows.length };
}
