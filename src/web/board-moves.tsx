// Going through the board's cards and moving them: the card chosen is the one with the page's real focus.

import { ErrorLine, useAction, useCommand, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import {
	createContext,
	type FocusEvent,
	type KeyboardEvent,
	type MouseEvent,
	type PointerEvent,
	type PointerEventHandler,
	type RefObject,
	use,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import type { TaskId } from "../contract.ts";
import {
	adjacentColumn,
	dropColumnOf,
	neighbourOf,
	type Position,
	type Step,
	steppedPriority,
} from "../domain/board-moves.ts";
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

/** Where an arrow goes from a card's title; undefined for any other press, which stays the browser's. A list has none beside. */
function arrowStep({ key, target, ctrlKey, metaKey, altKey, shiftKey }: KeyboardEvent): Step | undefined {
	if (ctrlKey || metaKey || altKey || shiftKey) return undefined;
	if (!(target instanceof Element && target.matches(TITLE))) return undefined;
	const step = ARROWS[key];
	const isSideways = step === "left" || step === "right";
	return isSideways && target.closest("[data-hub-row]") !== null ? undefined : step;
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
	const [pendingId, setPendingId] = useState<TaskId | null>(null);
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
		if (pendingId !== null) return;
		setPendingId(asked.taskId);
		const shown = board.current === null ? [] : positionsIn(board.current);
		const beside = neighbourOf(shown, asked.taskId, "next") ?? neighbourOf(shown, asked.taskId, "previous");
		followed.current = { asked, beside };
		const result = await action.run((context) => hub.updateTask(asked, context));
		setPendingId(null);
		if (result.kind === "done") setTold(words);
		else followed.current = undefined;
	};
	return { change, told, pendingId, error: action.error };
}

type Dragging = {
	readonly taskId: TaskId;
	readonly from: TaskColumn;
	/** The column under the pointer, where the task may go. */
	readonly over: TaskColumn | null;
	/** The lane of the task's project, the only one that it may be dropped in. */
	readonly lane: string;
};

type BoardMoves = {
	readonly dragging: Dragging | null;
	/** The task whose change isn't answered yet. */
	readonly pendingId: TaskId | null;
	readonly cardProps: (task: Task) => { readonly onPointerDown?: PointerEventHandler };
};

/** What the board's cards and columns take from it. Without a board around them, as beside a chat, nothing moves. */
export const BoardMovesContext = createContext<BoardMoves>({
	dragging: null,
	pendingId: null,
	cardProps: () => ({}),
});

/** How a column looks to the card dragged over the board; undefined where the board has no drag, or not for it. */
export function useDropMark(column: TaskColumn, lane: string | undefined): "over" | "origin" | undefined {
	const { dragging } = use(BoardMovesContext);
	if (dragging === null || (lane !== undefined && lane !== dragging.lane)) return undefined;
	if (dragging.over === column) return "over";
	return dragging.from === column ? "origin" : undefined;
}

/** How far the mouse goes before a press is a drag, in pixels. */
const DRAG_START = 6;
/** What a card holds with a press of its own. */
const OWN_PRESS = `a, button:not(${TITLE}), input, [role="button"], [data-hub-pr]`;

type Point = { readonly left: number; readonly top: number };
type Press = Point & { readonly task: Task; readonly card: Element };

const pointOf = ({ clientX, clientY }: PointerEvent): Point => ({ left: clientX, top: clientY });
const besidePoint = ({ left, top }: Point) => `translate(${left + 12}px, ${top + 12}px)`;

const isPlainPress = ({ pointerType, button, ctrlKey, metaKey, altKey, shiftKey }: PointerEvent) =>
	pointerType === "mouse" && button === 0 && !(ctrlKey || metaKey || altKey || shiftKey);

/** The column of the page at the point, if the task may go there. */
function dropAt({ left, top }: Point, task: Task): TaskColumn | undefined {
	const under = document.elementFromPoint(left, top);
	const column = under === null ? undefined : columnOf(under);
	if (under === null || column === undefined) return undefined;
	const lane = under.closest<HTMLElement>("[data-hub-swimlane]")?.dataset.hubSwimlane ?? null;
	return dropColumnOf(task, { column, lane });
}

/** Drops the click that ends a drag, which would open the task; any later click is another press's. */
function useClickDropped() {
	const isDropped = useRef(false);
	const drop = (next: boolean) => {
		isDropped.current = next;
	};
	const onClickCapture = (event: MouseEvent) => {
		if (!isDropped.current) return;
		drop(false);
		event.preventDefault();
		event.stopPropagation();
	};
	return { drop, onClickCapture };
}

/** The presses on the board's cards that may become a drag: the mouse's own button on the card itself. */
function useCardPress() {
	const narrow = useNarrowViewport();
	const press = useRef<Press>(undefined);
	const { drop, onClickCapture } = useClickDropped();
	const cardProps = (task: Task) => {
		if (narrow) return {};
		const onPointerDown = (event: PointerEvent) => {
			const { target, currentTarget: card } = event;
			const isOwn = target instanceof Element && target.closest(OWN_PRESS) !== null;
			press.current = isOwn || !isPlainPress(event) ? undefined : { ...pointOf(event), task, card };
		};
		return { onPointerDown };
	};
	return { press, cardProps, dropClick: drop, onClickCapture };
}

/** The drag under way, which a window that loses the focus ends. */
function useDragging(press: RefObject<Press | undefined>) {
	const [dragging, setDragging] = useState<(Dragging & { readonly start: Point }) | null>(null);
	const isDragging = dragging !== null;
	const cancel = useCallback(() => {
		press.current = undefined;
		setDragging(null);
	}, [press]);
	useEffect(() => {
		if (!isDragging) return;
		window.addEventListener("blur", cancel);
		return () => window.removeEventListener("blur", cancel);
	}, [isDragging, cancel]);
	return { dragging, setDragging, cancel };
}

/**
 * Cards dragged to another column with the mouse. The press is the card's, the rest is the board's: the first move may
 * have left the card already.
 */
function useCardDrag(onDrop: (task: Task, column: TaskColumn) => void) {
	const { press, cardProps, dropClick, onClickCapture } = useCardPress();
	const { dragging, setDragging, cancel } = useDragging(press);
	const chipElement = useRef<HTMLDivElement>(null);
	const begin = ({ task, card }: Press, event: PointerEvent) => {
		card.setPointerCapture(event.pointerId);
		card.querySelector<HTMLElement>(TITLE)?.focus({ preventScroll: true });
		dropClick(true);
		const { taskId, projectId, column } = task;
		const start = pointOf(event);
		setDragging({ taskId, from: column, over: dropAt(start, task) ?? null, lane: projectId, start });
	};
	const onPointerMove = (event: PointerEvent) => {
		const pressed = press.current;
		if (pressed === undefined) return;
		if ((event.buttons & 1) === 0) return cancel();
		const point = pointOf(event);
		if (dragging === null) {
			if (Math.hypot(point.left - pressed.left, point.top - pressed.top) > DRAG_START) begin(pressed, event);
			return;
		}
		if (chipElement.current !== null) chipElement.current.style.transform = besidePoint(point);
		const over = dropAt(point, pressed.task) ?? null;
		if (over !== dragging.over) setDragging({ ...dragging, over });
	};
	const onPointerUp = (event: PointerEvent) => {
		const pressed = press.current;
		const column = dragging === null || pressed === undefined ? undefined : dropAt(pointOf(event), pressed.task);
		cancel();
		// The browser sends this press's click, if any, before a timer runs.
		setTimeout(() => dropClick(false));
		if (pressed !== undefined && column !== undefined) onDrop(pressed.task, column);
	};
	const handlers = {
		onPointerMove,
		onPointerUp,
		onPointerCancel: cancel,
		onLostPointerCapture: cancel,
		onClickCapture,
	};
	const chip = dragging === null ? null : { taskId: dragging.taskId, start: dragging.start, ref: chipElement };
	return { dragging, cardProps, chip, handlers, cancel };
}

type DragChipProps = {
	readonly chip: ReturnType<typeof useCardDrag>["chip"];
	readonly issueKeys: ReadonlyMap<TaskId, string>;
};

/** The dragged card's key and title, beside the pointer. */
export function DragChip({ chip, issueKeys }: DragChipProps) {
	const { tasks } = useHub();
	if (chip === null) return null;
	const { taskId, start, ref } = chip;
	return (
		<div
			aria-hidden="true"
			className={styles.dragChip}
			data-hub-drag-chip=""
			ref={ref}
			style={{ transform: besidePoint(start) }}
		>
			<span className={styles.chipKey}>{issueKeys.get(taskId)}</span>
			<span className={styles.chipTitle}>{tasks.find((task) => task.taskId === taskId)?.title}</span>
		</div>
	);
}

/** The keys that change the task with the focus, off where there is none to change; answers how a task is moved. */
function useChangeKeys(change: ReturnType<typeof useBoardChanges>["change"], changing: Task | undefined) {
	const text = useTexts();
	const moveTo = ({ taskId, title }: Task, column: TaskColumn) =>
		void change({ taskId, column }, text("movedTo", title, column));
	const move = (by: -1 | 1) => {
		if (changing === undefined) return undefined;
		const column = adjacentColumn(changing.column, by);
		return column === undefined ? undefined : () => moveTo(changing, column);
	};
	const prioritize = (by: -1 | 1) => {
		if (changing === undefined) return undefined;
		const { taskId, title } = changing;
		const priority = steppedPriority(changing.priority, by);
		return () => void change({ taskId, priority }, text("prioritySet", title, priority));
	};
	useCommand(MoveTaskLeft, move(-1));
	useCommand(MoveTaskRight, move(1));
	useCommand(RaisePriority, prioritize(1));
	useCommand(LowerPriority, prioritize(-1));
	return moveTo;
}

/** The board's keys and what they change: what its root element takes for them, and what it tells. */
export function useBoardMoves() {
	const { tasks } = useHub();
	const ref = useRef<HTMLDivElement>(null);
	const [focusedId, setFocusedId] = useState<TaskId | null>(null);
	const { change, pendingId, ...outcome } = useBoardChanges(ref);
	const moveTo = useChangeKeys(
		change,
		pendingId === null ? tasks.find(({ taskId }) => taskId === focusedId) : undefined,
	);
	const { dragging, cardProps, chip, handlers, cancel } = useCardDrag(moveTo);
	const go = (step: Step) => {
		const board = ref.current;
		if (board === null) return;
		const to = neighbourOf(positionsIn(board), focusedIn(board), step);
		if (to !== undefined) focusTask(board, to);
	};
	useCommand(NextTask, () => go("next"));
	useCommand(PreviousTask, () => go("previous"));
	const onKeyDown = (event: KeyboardEvent) => {
		const step = arrowStep(event);
		const isCancel = dragging !== null && event.key === "Escape";
		if (step === undefined && !isCancel) return;
		event.preventDefault();
		if (step === undefined) cancel();
		else go(step);
	};
	const root = {
		...handlers,
		"data-hub-board": dragging === null ? "" : "dragging",
		className: styles.boardRoot,
		ref,
		onKeyDown,
		onFocus: ({ target }: FocusEvent) => setFocusedId(idOf(elementOf(target))),
		onBlur: () => setFocusedId(null),
	};
	return { root, moves: { dragging, pendingId, cardProps }, chip, ...outcome };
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
