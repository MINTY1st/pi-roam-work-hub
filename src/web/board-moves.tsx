// Going through the board's cards and moving them: the card chosen is the one with the page's real focus.

import { ErrorLine, useAction, useCommand } from "@earendil-works/pi-roam/v1/web";
import { type FocusEvent, type KeyboardEvent, type RefObject, useEffect, useRef, useState } from "react";
import type { TaskId } from "../contract.ts";
import { adjacentColumn, neighbourOf, type Position, type Step, steppedPriority } from "../domain/board-moves.ts";
import { TASK_COLUMNS, type Task, type TaskColumn, type TaskPriority } from "../own.ts";
import { LowerPriority, MoveTaskLeft, MoveTaskRight, NextTask, PreviousTask, RaisePriority } from "./board-commands.ts";
import styles from "./board-extras.module.css";
import { useHub, useTexts } from "./hub-kit.tsx";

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

/** The task with the page's focus, on its title or on another control of its card. */
function focusedIn(board: HTMLElement): TaskId | null {
	const { activeElement } = document;
	return activeElement !== null && board.contains(activeElement) ? idOf(elementOf(activeElement)) : null;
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

/** What the board itself changes of a task: its column or its priority, and nothing else (so no run starts by it). */
type Change = { readonly taskId: TaskId; readonly column?: TaskColumn; readonly priority?: TaskPriority };

const hasChanged = (task: Task | undefined, { column, priority }: Change) =>
	(column === undefined || task?.column === column) && (priority === undefined || task?.priority === priority);

/**
 * The board's changes to its tasks, one at a time, each told once it is done. A card that a change draws anew loses the
 * focus: it gets it back, or the card beside where it was, if the page no longer shows it.
 */
function useBoardChanges(board: RefObject<HTMLDivElement | null>) {
	const { hub, tasks } = useHub();
	const action = useAction();
	const [told, setTold] = useState("");
	const followed = useRef<{ readonly asked: Change; readonly beside: TaskId | undefined }>(undefined);
	useEffect(() => {
		if (followed.current === undefined || board.current === null) return;
		const { asked, beside } = followed.current;
		if (
			!hasChanged(
				tasks.find(({ taskId }) => taskId === asked.taskId),
				asked,
			)
		)
			return;
		followed.current = undefined;
		if (document.activeElement !== document.body) return;
		const isShown = positionsIn(board.current).some(({ taskId }) => taskId === asked.taskId);
		const next = isShown ? asked.taskId : beside;
		if (next !== undefined) focusTask(board.current, next);
	}, [tasks, board]);
	const change = async (asked: Change, words: string) => {
		const shown = board.current === null ? [] : positionsIn(board.current);
		const beside = neighbourOf(shown, asked.taskId, "next") ?? neighbourOf(shown, asked.taskId, "previous");
		followed.current = { asked, beside };
		const result = await action.run((context) => hub.updateTask(asked, context));
		if (result.kind === "done") setTold(words);
		else if (result.kind === "failed") followed.current = undefined;
	};
	return { change, told, pending: action.pending, error: action.error };
}

/** The board's keys and what they change: what its root element takes for them, and what it tells. */
export function useBoardMoves() {
	const text = useTexts();
	const { tasks } = useHub();
	const ref = useRef<HTMLDivElement>(null);
	const [focusedId, setFocusedId] = useState<TaskId | null>(null);
	const { change, pending, ...outcome } = useBoardChanges(ref);
	const go = (step: Step) => {
		const board = ref.current;
		if (board === null) return;
		const to = neighbourOf(positionsIn(board), focusedIn(board), step);
		if (to !== undefined) focusTask(board, to);
	};
	const changing = pending ? undefined : tasks.find(({ taskId }) => taskId === focusedId);
	const move = (by: -1 | 1) => {
		if (changing === undefined) return undefined;
		const column = adjacentColumn(changing.column, by);
		if (column === undefined) return undefined;
		const { taskId, title } = changing;
		return () => void change({ taskId, column }, text("movedTo", title, column));
	};
	const prioritize = (by: -1 | 1) => {
		if (changing === undefined) return undefined;
		const { taskId, title } = changing;
		const priority = steppedPriority(changing.priority, by);
		return () => void change({ taskId, priority }, text("prioritySet", title, priority));
	};
	useCommand(NextTask, () => go("next"));
	useCommand(PreviousTask, () => go("previous"));
	useCommand(MoveTaskLeft, move(-1));
	useCommand(MoveTaskRight, move(1));
	useCommand(RaisePriority, prioritize(1));
	useCommand(LowerPriority, prioritize(-1));
	const onKeyDown = (event: KeyboardEvent) => {
		const step = arrowStep(event);
		if (step === undefined) return;
		event.preventDefault();
		go(step);
	};
	const root = {
		ref,
		onKeyDown,
		onFocus: ({ target }: FocusEvent) => setFocusedId(idOf(elementOf(target))),
		onBlur: () => setFocusedId(null),
	};
	return { root, ...outcome };
}

/** What the last change did, for a screen reader, and why it was refused, for everyone. */
export function BoardOutcome({ told, error }: { readonly told: string; readonly error: string | undefined }) {
	return (
		<>
			<output aria-live="polite" className={styles.unseen} data-hub-board-status="">
				{told}
			</output>
			{error === undefined ? null : <ErrorLine text={error} />}
		</>
	);
}
