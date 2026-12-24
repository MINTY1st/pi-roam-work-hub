// How the board shows its tasks, which the owner chooses for each device. All pure.

import type { Task, TaskColumn } from "../own.ts";

export const BOARD_VIEWS = ["board", "list"] as const;
export type BoardLayout = (typeof BOARD_VIEWS)[number];
export const TASK_SORTS = ["manual", "priority", "due"] as const;
export type TaskSort = (typeof TASK_SORTS)[number];

export type BoardDisplay = {
	readonly sort: TaskSort;
	readonly showsPriority: boolean;
	readonly showsDue: boolean;
	readonly showsTags: boolean;
	readonly hidesEmptyColumns: boolean;
};

export function sortedTasks(tasks: readonly Task[], _sort: TaskSort): Task[] {
	return [...tasks];
}
