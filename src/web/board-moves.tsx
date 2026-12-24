import { useCommand } from "@earendil-works/pi-roam/v1/web";
import { createContext, type KeyboardEvent, type ReactNode, useRef } from "react";
import type { TaskId } from "../contract.ts";
import { neighbourOf, type Position, type Step } from "../domain/board-moves.ts";
import type { Task } from "../own.ts";
import { NextTask, PreviousTask } from "./board-commands.ts";
import { useHub, useTexts } from "./hub-kit.tsx";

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

const arrows = new Map<string, Step>([
	["ArrowUp", "up"],
	["ArrowDown", "down"],
	["ArrowLeft", "left"],
	["ArrowRight", "right"],
]);

function modified(event: Pick<KeyboardEvent, "shiftKey" | "ctrlKey" | "metaKey" | "altKey">) {
	return event.shiftKey || event.ctrlKey || event.metaKey || event.altKey;
}

function arrowOf(event: KeyboardEvent): Step | undefined {
	if (event.defaultPrevented || modified(event) || event.nativeEvent.isComposing || event.keyCode === 229) return;
	if (!(event.target instanceof Element) || !event.target.matches(openButton)) return;
	const direction = arrows.get(event.key);
	if (event.target.closest("[data-hub-row]") && (direction === "left" || direction === "right")) return;
	return direction;
}

export function BoardMoves({ children }: { readonly children: ReactNode }) {
	const text = useTexts();
	const root = useRef<HTMLFieldSetElement>(null);
	const { tasks } = useHub();
	const step = (direction: Step) => {
		const shown = targetsOf(root.current, tasks);
		const from = shown.find((row) => row.button === document.activeElement)?.taskId ?? null;
		focusTask(shown, neighbourOf(shown, from, direction));
	};
	const onKeyDown = (event: KeyboardEvent) => {
		const direction = arrowOf(event);
		if (!direction) return;
		event.preventDefault();
		step(direction);
	};
	useCommand(NextTask, () => step("next"));
	useCommand(PreviousTask, () => step("previous"));
	return (
		<fieldset aria-label={text("board")} data-hub-board="" ref={root} onKeyDown={onKeyDown}>
			{children}
		</fieldset>
	);
}
