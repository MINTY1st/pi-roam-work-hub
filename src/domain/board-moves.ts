import type { TaskId } from "../contract.ts";
import { TASK_COLUMNS, TASK_PRIORITIES, type Task, type TaskColumn, type TaskPriority } from "../own.ts";

export type Position = { readonly taskId: TaskId; readonly column: TaskColumn; readonly lane: string };
export type Step = "next" | "previous" | "up" | "down" | "left" | "right";

export function neighbourOf(shown: readonly Position[], from: TaskId | null, step: Step): TaskId | undefined {
	const index = shown.findIndex(({ taskId }) => taskId === from);
	if (step === "next") return shown[index + 1]?.taskId;
	if (step === "previous") return shown[index === -1 ? shown.length - 1 : index - 1]?.taskId;
	const current = shown[index];
	return current === undefined ? undefined : arrowTarget(shown, current, step);
}

function arrowTarget(shown: readonly Position[], current: Position, step: Step): TaskId | undefined {
	const inColumn = (column: TaskColumn) =>
		shown.filter((item) => item.lane === current.lane && item.column === column);
	const here = inColumn(current.column);
	const row = here.indexOf(current);
	if (step === "up" || step === "down") return here[row + (step === "up" ? -1 : 1)]?.taskId;
	const at = TASK_COLUMNS.indexOf(current.column);
	const columns = step === "left" ? TASK_COLUMNS.slice(0, at).reverse() : TASK_COLUMNS.slice(at + 1);
	for (const column of columns) {
		const there = inColumn(column);
		if (there.length) return (there[row] ?? there.at(-1))?.taskId;
	}
	return undefined;
}

export function adjacentColumn(column: TaskColumn, by: -1 | 1): TaskColumn | undefined {
	return TASK_COLUMNS[TASK_COLUMNS.indexOf(column) + by];
}

export function steppedPriority(priority: TaskPriority, by: -1 | 1): TaskPriority {
	return TASK_PRIORITIES.at(TASK_PRIORITIES.indexOf(priority) + by) ?? "low";
}

export function dropColumnOf(
	task: Pick<Task, "column" | "projectId">,
	over: { column: TaskColumn; lane: string | null } | null,
): TaskColumn | undefined {
	if (over === null || over.column === task.column) return undefined;
	return over.lane === null || over.lane === task.projectId ? over.column : undefined;
}
