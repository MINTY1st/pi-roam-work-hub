import { useCommand } from "@earendil-works/pi-roam/v1/web";
import { createContext, type ReactNode, useRef } from "react";
import type { TaskId } from "../contract.ts";
import { neighbourOf, type Position, type Step } from "../domain/board-moves.ts";
import type { Task } from "../own.ts";
import { NextTask, PreviousTask } from "./board-commands.ts";
import { useHub } from "./hub-kit.tsx";

export const BoardMovesContext = createContext({ dragging: null });

type Target = Position & { readonly button: HTMLElement };
const openButton = "[data-hub-task-open]";

/** Keep DOM order: filtering, narrow view and folded swimlanes can all hide parts of the snapshot. */
function targetsOf(root: HTMLElement | null, tasks: readonly Task[]): Target[] {
	const byId = new Map<string, Task>(tasks.map((task) => [task.taskId, task]));
	const shown: Target[] = [];
	for (const button of root?.querySelectorAll<HTMLElement>(openButton) ?? []) {
		const id = button.closest<HTMLElement>("[data-hub-task]")?.dataset.hubTask;
		const task = id === undefined ? undefined : byId.get(id);
		if (!task) continue;
		const lane = button.closest<HTMLElement>("[data-hub-swimlane]")?.dataset.hubSwimlane ?? "";
		shown.push({ button, lane, column: task.column, taskId: task.taskId });
	}
	return shown;
}

function focusTask(shown: readonly Target[], taskId: TaskId | undefined) {
	const target = shown.find((row) => row.taskId === taskId);
	target?.button.focus({ preventScroll: true });
	target?.button.scrollIntoView?.({ block: "nearest", inline: "nearest" });
}

export function BoardMoves({ children }: { readonly children: ReactNode }) {
	const root = useRef<HTMLDivElement>(null);
	const { tasks } = useHub();
	const step = (direction: Step) => {
		const shown = targetsOf(root.current, tasks);
		const from = shown.find((row) => row.button === document.activeElement)?.taskId ?? null;
		focusTask(shown, neighbourOf(shown, from, direction));
	};
	useCommand(NextTask, () => step("next"));
	useCommand(PreviousTask, () => step("previous"));
	return (
		<div data-hub-board="" ref={root}>
			{children}
		</div>
	);
}
