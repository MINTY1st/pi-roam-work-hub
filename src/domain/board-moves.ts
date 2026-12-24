// Where a step or a drop on the board leads. All pure: the page says what it shows, in the order it shows it.

import type { TaskId } from "../contract.ts";
import { TASK_COLUMNS, TASK_PRIORITIES, type Task, type TaskColumn, type TaskPriority } from "../own.ts";

/** A task shown: its column, and its lane, "" where there are none. */
export type Position = { readonly taskId: TaskId; readonly column: TaskColumn; readonly lane: string };
export type Step = "next" | "previous" | "up" | "down" | "left" | "right";
/** A column on the page, in a project's lane or in none. */
export type DropPlace = { readonly column: TaskColumn; readonly lane: string | null };

/** The task a step from `from` reaches among those shown, or undefined to stay. */
export function neighbourOf(shown: readonly Position[], from: TaskId | null, step: Step): TaskId | undefined {
	const at = shown.findIndex(({ taskId }) => taskId === from);
	if (step === "next") return shown[at + 1]?.taskId;
	if (step === "previous") return (at === -1 ? shown.at(-1) : shown[at - 1])?.taskId;
	const own = shown[at];
	if (own === undefined) return undefined;
	const lane = shown.filter((other) => other.lane === own.lane);
	const inColumn = (column: TaskColumn) => lane.filter((other) => other.column === column);
	const height = inColumn(own.column).indexOf(own);
	if (step === "up" || step === "down") return inColumn(own.column)[height + (step === "up" ? -1 : 1)]?.taskId;
	const beside = columnsBeside(own.column, step).map(inColumn);
	const nearest = beside.find((column) => column.length > 0);
	return (nearest?.[height] ?? nearest?.at(-1))?.taskId;
}

/** The columns at one side, the nearest first. */
function columnsBeside(column: TaskColumn, side: "left" | "right"): TaskColumn[] {
	const at = TASK_COLUMNS.indexOf(column);
	return side === "right" ? TASK_COLUMNS.slice(at + 1) : TASK_COLUMNS.slice(0, at).toReversed();
}

export function adjacentColumn(column: TaskColumn, by: -1 | 1): TaskColumn | undefined {
	return TASK_COLUMNS[TASK_COLUMNS.indexOf(column) + by];
}

/** The next priority, or the one before; round again after the last. */
export function steppedPriority(priority: TaskPriority, by: -1 | 1): TaskPriority {
	return TASK_PRIORITIES.at((TASK_PRIORITIES.indexOf(priority) + by) % TASK_PRIORITIES.length) ?? priority;
}

/** Where a drop takes the task, or undefined for a place that would change nothing or belongs to another project. */
export function dropColumnOf(
	{ column, projectId }: Pick<Task, "column" | "projectId">,
	over: DropPlace | null,
): TaskColumn | undefined {
	if (over === null || over.column === column) return undefined;
	return over.lane === null || over.lane === projectId ? over.column : undefined;
}
