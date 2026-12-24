import { TASK_PRIORITIES, type Task } from "../own.ts";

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
