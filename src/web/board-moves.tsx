// Going through the board's cards and moving them: the card chosen is the one with the page's real focus.

import { useCommand } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, useRef } from "react";
import type { TaskId } from "../contract.ts";
import { neighbourOf, type Position, type Step } from "../domain/board-moves.ts";
import { TASK_COLUMNS, type TaskColumn } from "../own.ts";
import { NextTask, PreviousTask } from "./board-commands.ts";

const TASK = "[data-hub-task]";
/** The button of a card or a row that opens its task. */
const TITLE = "[data-hub-task-open]";

const elementOf = (inside: Element) => inside.closest<HTMLElement>(TASK);
const idOf = (element: HTMLElement | null | undefined) => (element?.dataset.hubTask ?? null) as TaskId | null;

function columnOf(inside: Element): TaskColumn | undefined {
	const shown = inside.closest<HTMLElement>("[data-hub-column]")?.dataset.hubColumn;
	return TASK_COLUMNS.find((column) => column === shown);
}

/** The tasks as the page shows them: what is collapsed, filtered out or in a column not shown isn't among them. */
function positionsIn(board: HTMLElement): Position[] {
	return [...board.querySelectorAll<HTMLElement>(TASK)].flatMap((element) => {
		const taskId = idOf(element);
		const column = columnOf(element);
		if (taskId === null || column === undefined) return [];
		return [{ taskId, column, lane: element.closest<HTMLElement>("[data-hub-swimlane]")?.dataset.hubSwimlane ?? "" }];
	});
}

function focusTask(board: HTMLElement, taskId: TaskId): void {
	const element = [...board.querySelectorAll<HTMLElement>(TASK)].find((shown) => idOf(shown) === taskId);
	const title = element?.querySelector<HTMLElement>(TITLE);
	title?.focus();
	title?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

const ARROWS: Readonly<Record<string, Step>> = {
	ArrowDown: "down",
	ArrowUp: "up",
	ArrowLeft: "left",
	ArrowRight: "right",
};

/** Where an arrow goes from a card's title; undefined for any other press, which stays the browser's. */
function arrowStep({ key, target, ctrlKey, metaKey, altKey, shiftKey }: KeyboardEvent): Step | undefined {
	if (ctrlKey || metaKey || altKey || shiftKey) return undefined;
	return target instanceof Element && target.matches(TITLE) ? ARROWS[key] : undefined;
}

/** The board's keys: what its root element takes for them. */
export function useBoardKeys() {
	const ref = useRef<HTMLDivElement>(null);
	const go = (step: Step) => {
		const board = ref.current;
		if (board === null) return;
		const { activeElement } = document;
		const from = activeElement !== null && board.contains(activeElement) ? idOf(elementOf(activeElement)) : null;
		const to = neighbourOf(positionsIn(board), from, step);
		if (to !== undefined) focusTask(board, to);
	};
	useCommand(NextTask, () => go("next"));
	useCommand(PreviousTask, () => go("previous"));
	const onKeyDown = (event: KeyboardEvent) => {
		const step = arrowStep(event);
		if (step === undefined) return;
		event.preventDefault();
		go(step);
	};
	return { ref, onKeyDown };
}
