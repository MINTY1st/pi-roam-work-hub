// What the board's page tests share: presses sent where a browser sends them, and the page read as words and marks.
import assert from "node:assert/strict";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { fireEvent, waitFor } from "@testing-library/dom";
import type { Project, PrSyncSnapshot, Task } from "../src/own.ts";
import { aHub, aProject, hub, opened } from "./web-kit.tsx";

/** Waits for what `check` asserts; the page's own register sets a wait no end. */
export const until = (check: () => void) => waitFor(check, { timeout: 5000 });
/** Waits for a value. */
export async function becomes(read: () => unknown, expected: unknown): Promise<void> {
	await until(() => assert.deepEqual(read(), expected, `${read}`));
}

/** Where the symbols are on a keyboard: Pi Roam reads them by place. */
const PLACES: Readonly<Record<string, string>> = {
	"[": "BracketLeft",
	"]": "BracketRight",
	"/": "Slash",
	"?": "Slash",
};

/** Presses a key where the focus is; answers whether the page left it to the browser. */
export const press = (key: string, more: KeyboardEventInit = {}) =>
	fireEvent.keyDown(document.activeElement ?? document.body, {
		key,
		code: PLACES[key] ?? "",
		shiftKey: key === "?" || key === "P",
		...more,
	});

/** Takes the focus from whatever has it. */
export function blurred(): void {
	const { activeElement } = document;
	if (activeElement instanceof HTMLElement) activeElement.blur();
}

/** The task whose title has the focus. */
export const focused = () =>
	document.activeElement?.matches("[data-hub-task-open]")
		? document.activeElement.closest<HTMLElement>("[data-hub-task]")?.dataset.hubTask
		: undefined;

export function pressed(key: string) {
	press(key);
	return focused();
}

export const cardOf = (taskId: string) => {
	const card = document.querySelector<HTMLElement>(`[data-hub-task="${taskId}"]`);
	assert.ok(card, `no card of ${taskId}`);
	return card;
};

/** Lets the page draw what the last event changed. */
export const drawn = () => new Promise<void>((resolve) => setTimeout(resolve, 20));

export async function focusCard(taskId: string): Promise<void> {
	cardOf(taskId).querySelector<HTMLElement>("[data-hub-task-open]")?.focus();
	await drawn();
}
export const columnOf = (taskId: string) =>
	document.querySelector(`[data-hub-task="${taskId}"]`)?.closest<HTMLElement>("[data-hub-column]")?.dataset.hubColumn;
export const statusLine = () => document.querySelector("output[data-hub-board-status]")?.textContent;

export const DRAWER = "[data-hub-drawer]";
export const drawerTitle = () => document.querySelector(DRAWER)?.querySelector("h2")?.textContent;

/** Opens the board of the tasks, once it shows them. */
export async function openedBoard(
	tasks: readonly Task[],
	opening: Parameters<typeof opened>[1] = {},
	projects: readonly Project[] = [aProject()],
): Promise<PageStandIns> {
	const page = await opened(aHub({ projects: [...projects], tasks: [...tasks] }), opening);
	await until(() => assert.ok(document.querySelector("[data-hub-task]")));
	return page;
}

/** Sets the hub as the server does once it did what was asked: the tasks, but for what changed of each. */
export function served(
	tasks: readonly Task[],
	changes: Partial<Record<string, Partial<Task>>>,
	more: Parameters<typeof aHub>[0] = {},
): void {
	hub.set(aHub({ projects: [aProject()], ...more, tasks: tasks.map((one) => ({ ...one, ...changes[one.taskId] })) }));
}

/** What gh says of a pull request that is open, with its checks passed. */
export const SYNCED: PrSyncSnapshot = {
	status: "synced",
	prState: "open",
	isDraft: false,
	ciStatus: "passing",
	mergeConflict: "clean",
	checksPassed: 3,
	checksFailed: 0,
	checksPending: 0,
	checksTotal: 3,
	checkedAtMs: 0,
};
