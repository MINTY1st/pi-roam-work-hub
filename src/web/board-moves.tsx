import { Text } from "@earendil-works/elanor-react";
import { ErrorLine, useAction, useCommand, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import {
	createContext,
	type FocusEvent,
	type KeyboardEvent,
	type MouseEvent,
	type PointerEvent,
	type ReactNode,
	type RefObject,
	useCallback,
	useContext,
	useEffect,
	useLayoutEffect,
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
import { useHub, useTexts } from "./hub-kit.tsx";
import styles from "./work-hub.module.css";

type Candidate = {
	readonly task: Task;
	readonly lane: string | null;
	readonly issue: string;
	readonly pointerId: number;
	readonly startX: number;
	readonly startY: number;
};

type Drag = Candidate & { readonly over?: TaskColumn; readonly left: number; readonly top: number };
type Moves = {
	readonly dragging: Drag | null;
	readonly pendingId: TaskId | null;
	readonly start?: (task: Task, event: PointerEvent) => void;
};
export const BoardMovesContext = createContext<Moves>({ dragging: null, pendingId: null });
const laneOf = (element: Element) => element.closest<HTMLElement>("[data-hub-swimlane]")?.dataset.hubSwimlane ?? null;

export function useDropMark(column: TaskColumn, lane: string | null) {
	const { dragging } = useContext(BoardMovesContext);
	if (!dragging || lane !== dragging.lane) return;
	if (column === dragging.task.column) return "origin";
	if (column === dragging.over) return "over";
}

function dropTarget(root: BoardRoot, task: Task, event: PointerEvent) {
	const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-hub-column]");
	if (!hit || !root.current?.contains(hit)) return;
	const column = TASK_COLUMNS.find((value) => value === hit.dataset.hubColumn);
	if (column) return dropColumnOf(task, { column, lane: laneOf(hit) });
}

function useCancelDrag(root: BoardRoot, candidate: RefObject<Candidate | null>, clear: (value: null) => void) {
	const cancel = useCallback(() => {
		const active = candidate.current;
		if (!active) return false;
		candidate.current = null;
		if (root.current?.hasPointerCapture(active.pointerId)) root.current.releasePointerCapture(active.pointerId);
		clear(null);
		return true;
	}, [candidate, clear, root]);
	useEffect(() => {
		window.addEventListener("blur", cancel);
		return () => window.removeEventListener("blur", cancel);
	}, [cancel]);
	return cancel;
}

/** A browser can synthesize a click on release. Do not mask a later click when it doesn't. */
function useTrailingClick() {
	const skipClick = useRef(false);
	const suppress = () => {
		skipClick.current = true;
		window.setTimeout(() => {
			skipClick.current = false;
		}, 0);
	};
	const onClickCapture = (event: MouseEvent) => {
		if (!skipClick.current) return;
		skipClick.current = false;
		event.preventDefault();
		event.stopPropagation();
	};
	return { suppress, onClickCapture };
}

function draggable(event: PointerEvent) {
	if (event.pointerType !== "mouse" || event.button !== 0 || modified(event)) return false;
	return (
		event.target instanceof Element &&
		!event.target.closest('a, button:not([data-hub-task-open]), input, [role="button"], [data-hub-pr-fact]')
	);
}

function useCardDrag(root: BoardRoot, changes: ReturnType<typeof useBoardChanges>) {
	const narrow = useNarrowViewport();
	const candidate = useRef<Candidate | null>(null);
	const { suppress, onClickCapture } = useTrailingClick();
	const [dragging, setDragging] = useState<Drag | null>(null);
	const cancel = useCancelDrag(root, candidate, setDragging);
	const abandon = (event: PointerEvent) => {
		if (candidate.current?.pointerId === event.pointerId) cancel();
	};
	const start = (task: Task, event: PointerEvent) => {
		if (narrow || changes.pendingId !== null || !draggable(event)) return;
		const { currentTarget, pointerId, clientX: startX, clientY: startY } = event;
		const issue = currentTarget.querySelector("[data-hub-issue-key]")?.textContent ?? "";
		candidate.current = { task, lane: laneOf(currentTarget), issue, pointerId, startX, startY };
	};
	const onPointerMove = (event: PointerEvent) => {
		const active = candidate.current;
		if (!active || active.pointerId !== event.pointerId) return;
		if ((event.buttons & 1) === 0) return void cancel();
		const { clientX: left, clientY: top } = event;
		if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
			if (Math.hypot(left - active.startX, top - active.startY) <= 6) return;
			event.currentTarget.setPointerCapture(event.pointerId);
		}
		setDragging({ ...active, left, top, over: dropTarget(root, active.task, event) });
	};
	const onPointerUp = (event: PointerEvent) => {
		const active = candidate.current;
		if (!active || active.pointerId !== event.pointerId) return;
		candidate.current = null;
		if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
		setDragging(null);
		suppress();
		const column = dropTarget(root, active.task, event);
		if (column) void changes.send(active.task, { column });
	};
	const moves = { start, dragging, pendingId: changes.pendingId };
	const events = {
		onPointerMove,
		onPointerUp,
		onClickCapture,
		onLostPointerCapture: abandon,
		onPointerCancel: abandon,
	};
	return { moves, events, cancel };
}

function DragChip({ drag }: { readonly drag: Drag }) {
	const text = useTexts();
	const transform = `translate(${drag.left + 12}px, ${drag.top + 12}px)`;
	return (
		<div data-hub-drag-chip="" aria-hidden="true" style={{ transform }}>
			{text("dragChip", drag.issue, drag.task.title)}
		</div>
	);
}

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
		const lane = laneOf(button) ?? "";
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

type BoardRoot = RefObject<HTMLElement | null>;
type Change = { readonly column: TaskColumn } | { readonly priority: TaskPriority };
type Follow = { readonly taskId: TaskId; readonly change: Change; readonly index: number };

function useFollow(root: BoardRoot, tasks: readonly Task[]) {
	const follow = useRef<Follow | null>(null);
	useLayoutEffect(() => {
		const expected = follow.current;
		if (expected === null) return;
		const { taskId, change, index } = expected;
		const updated = tasks.find((task) => task.taskId === taskId);
		if (updated && ("column" in change ? updated.column !== change.column : updated.priority !== change.priority))
			return;
		follow.current = null;
		const shown = targetsOf(root.current, tasks);
		const target = shown.find((row) => row.taskId === taskId) ?? shown[index] ?? shown[index - 1];
		// A late snapshot must not pull focus out of another control or a modal.
		if (document.activeElement === document.body) focusTask(shown, target?.taskId);
	}, [root, tasks]);
	return follow;
}

function useBoardChanges(root: BoardRoot) {
	const { tasks, hub } = useHub();
	const text = useTexts();
	const action = useAction();
	const follow = useFollow(root, tasks);
	const [status, setStatus] = useState("");
	const [pendingId, setPending] = useState<TaskId | null>(null);
	const send = async (task: Task, change: Change) => {
		const { taskId, title } = task;
		const index = targetsOf(root.current, tasks).findIndex((row) => row.taskId === taskId);
		const result = await action.run((context) => {
			follow.current = { taskId, change, index };
			setPending(taskId);
			setStatus("");
			return hub.updateTask({ taskId, ...change }, context);
		});
		if (result.kind === "busy") return;
		setPending(null);
		if (result.kind === "failed") follow.current = null;
		else
			setStatus(
				"column" in change ? text("movedTo", title, change.column) : text("prioritySet", title, change.priority),
			);
	};
	return { send, pendingId, status, error: action.error };
}

function taskAt(element: Element | null) {
	return element?.matches(openButton) ? element.closest<HTMLElement>("[data-hub-task]")?.dataset.hubTask : undefined;
}

function useMoveKeys(changes: ReturnType<typeof useBoardChanges>) {
	const { tasks } = useHub();
	const [focused, setFocused] = useState<string>();
	// Removing the focused node for a new snapshot need not fire a blur event.
	useLayoutEffect(() => {
		if (focused === undefined) return;
		const active = taskAt(document.activeElement);
		if (active !== focused) setFocused(active);
	});
	const task = changes.pendingId === null ? tasks.find((item) => item.taskId === focused) : undefined;
	const move = (by: -1 | 1) => {
		if (!task) return;
		const column = adjacentColumn(task.column, by);
		if (column !== undefined) return () => changes.send(task, { column });
	};
	const priority = (by: -1 | 1) =>
		task ? () => changes.send(task, { priority: steppedPriority(task.priority, by) }) : undefined;
	useCommand(RaisePriority, priority(1));
	useCommand(LowerPriority, priority(-1));
	useCommand(MoveTaskLeft, move(-1));
	useCommand(MoveTaskRight, move(1));
	return {
		onFocus: ({ target }: FocusEvent) => setFocused(taskAt(target)),
		onBlur: () => setFocused(undefined),
	};
}

export function BoardMoves({ children }: { readonly children: ReactNode }) {
	const text = useTexts();
	const root = useRef<HTMLFieldSetElement>(null);
	const { tasks } = useHub();
	const changes = useBoardChanges(root);
	const focus = useMoveKeys(changes);
	const { moves, events, cancel } = useCardDrag(root, changes);
	const step = (direction: Step) => {
		const shown = targetsOf(root.current, tasks);
		const from = shown.find((row) => row.button === document.activeElement)?.taskId ?? null;
		focusTask(shown, neighbourOf(shown, from, direction));
	};
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key === "Escape" && cancel()) {
			event.preventDefault();
			return;
		}
		const direction = arrowOf(event);
		if (!direction) return;
		event.preventDefault();
		step(direction);
	};
	useCommand(NextTask, () => step("next"));
	useCommand(PreviousTask, () => step("previous"));
	return (
		<fieldset
			{...focus}
			{...events}
			aria-label={text("board")}
			data-hub-board={moves.dragging ? "dragging" : ""}
			ref={root}
			onKeyDown={onKeyDown}
		>
			{changes.error === undefined ? null : <ErrorLine text={changes.error} />}
			<Text className={styles.quiet} role="status" aria-live="polite" data-hub-board-status="">
				{changes.status}
			</Text>
			<BoardMovesContext value={moves}>{children}</BoardMovesContext>
			{moves.dragging && <DragChip drag={moves.dragging} />}
		</fieldset>
	);
}
