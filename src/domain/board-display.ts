// How the board shows its tasks, which the owner chooses for each device. All pure.

import { TASK_PRIORITIES, type Task, type TaskColumn } from "../own.ts";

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

/** Shows what the board always showed. */
export const DEFAULT_DISPLAY: BoardDisplay = {
	sort: "manual",
	showsPriority: true,
	showsDue: true,
	showsTags: false,
	hidesEmptyColumns: false,
};

const byOrder = (left: Task, right: Task) => left.order - right.order;
const byPriority = (left: Task, right: Task) =>
	TASK_PRIORITIES.indexOf(right.priority) - TASK_PRIORITIES.indexOf(left.priority);

function byDueDate({ dueDate: left }: Task, { dueDate: right }: Task): number {
	if (left === right) return 0;
	if (left === null || right === null) return left === null ? 1 : -1;
	return left < right ? -1 : 1;
}

const COMPARES = { manual: () => 0, priority: byPriority, due: byDueDate } as const;

/** The tasks as they are shown; the board's own order decides between equals, and stays as it is. */
export function sortedTasks(tasks: readonly Task[], sort: TaskSort): Task[] {
	return tasks.toSorted((left, right) => COMPARES[sort](left, right) || byOrder(left, right));
}

/** The columns to draw: all, or without the empty ones; all again while a card is dragged, so that each takes a drop. */
export function shownColumns(
	columns: readonly TaskColumn[],
	tasks: readonly Pick<Task, "column">[],
	hidesEmpty: boolean,
	isDragging: boolean,
): TaskColumn[] {
	if (!hidesEmpty || isDragging) return [...columns];
	return columns.filter((column) => tasks.some((task) => task.column === column));
}
