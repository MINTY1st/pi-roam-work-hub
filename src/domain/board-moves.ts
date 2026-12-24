// Where a step or a drop on the board leads. All pure: the page says what it shows, in the order it shows it.

import type { TaskId } from "../contract.ts";
import type { Task, TaskColumn, TaskPriority } from "../own.ts";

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
	return undefined;
}

export function adjacentColumn(_column: TaskColumn, _by: -1 | 1): TaskColumn | undefined {
	return undefined;
}

export function steppedPriority(priority: TaskPriority, _by: -1 | 1): TaskPriority {
	return priority;
}

export function dropColumnOf(
	_task: Pick<Task, "column" | "projectId">,
	_over: DropPlace | null,
): TaskColumn | undefined {
	return undefined;
}
