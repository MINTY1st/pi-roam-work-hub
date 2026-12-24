import type { TaskId } from "../contract.ts";
import type { TaskColumn } from "../own.ts";

export type Position = { readonly taskId: TaskId; readonly column: TaskColumn; readonly lane: string };
export type Step = "next" | "previous" | "up" | "down" | "left" | "right";

export function neighbourOf(shown: readonly Position[], from: TaskId | null, step: Step): TaskId | undefined {
	const index = shown.findIndex(({ taskId }) => taskId === from);
	if (step === "next") return shown[index + 1]?.taskId;
	return shown[index === -1 ? shown.length - 1 : index - 1]?.taskId;
}
