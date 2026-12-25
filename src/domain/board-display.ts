import { TASK_PRIORITIES, type Task, type TaskColumn } from "../own.ts";

export const TASK_SORTS = ["manual", "priority", "due"] as const;
export type TaskSort = (typeof TASK_SORTS)[number];

export function sortedTasks(tasks: readonly Task[], sort: TaskSort): Task[] {
	return tasks.toSorted((left, right) => {
		const order = left.order - right.order;
		if (sort === "priority")
			return TASK_PRIORITIES.indexOf(right.priority) - TASK_PRIORITIES.indexOf(left.priority) || order;
		if (sort === "manual" || left.dueDate === right.dueDate) return order;
		if (left.dueDate === null) return 1;
		if (right.dueDate === null) return -1;
		return left.dueDate.localeCompare(right.dueDate);
	});
}

export const BOARD_VIEWS = ["board", "list"] as const;
export type BoardLayout = (typeof BOARD_VIEWS)[number];
export type BoardDisplay = {
	readonly sort: TaskSort;
	readonly showsPriority: boolean;
	readonly showsDue: boolean;
	readonly showsTags: boolean;
	readonly hidesEmptyColumns: boolean;
};
export const DEFAULT_DISPLAY: BoardDisplay = {
	sort: "manual",
	showsPriority: true,
	showsDue: true,
	showsTags: false,
	hidesEmptyColumns: false,
};

export function shownColumns(
	columns: readonly TaskColumn[],
	tasks: readonly Pick<Task, "column">[],
	hidesEmpty: boolean,
	isDragging: boolean,
): TaskColumn[] {
	if (!hidesEmpty || isDragging) return [...columns];
	const occupied = new Set(tasks.map(({ column }) => column));
	return columns.filter((column) => occupied.has(column));
}
