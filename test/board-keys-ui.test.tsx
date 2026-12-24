// The board from the keyboard: the presses go where a browser sends them, to what has the focus.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { fireEvent } from "@testing-library/dom";
import { aHub, aProject, aTask, closed, hubCalls, opened } from "./web-kit.tsx";

afterEach(closed);

/** Presses a key where the focus is; answers whether the page left it to the browser. */
const press = (key: string, more: KeyboardEventInit = {}) =>
	fireEvent.keyDown(document.activeElement ?? document.body, { key, ...more });
/** The task whose title has the focus. */
const focused = () =>
	document.activeElement?.matches("[data-hub-task-open]")
		? document.activeElement.closest<HTMLElement>("[data-hub-task]")?.dataset.hubTask
		: undefined;
const pressed = (key: string) => {
	press(key);
	return focused();
};

const TASKS = [
	aTask("a1", { order: 0 }),
	aTask("a2", { order: 1 }),
	aTask("c1", { column: "review", order: 0 }),
	aTask("d1", { column: "done", order: 0 }),
	aTask("d2", { column: "done", order: 1 }),
];

async function openedBoard(): Promise<PageStandIns> {
	const page = await opened(aHub({ projects: [aProject()], tasks: TASKS }));
	await page.screen.findByRole("button", { name: "Task a1" });
	return page;
}

test("T202 j and k go through the cards, from the first or the last where none has the focus", async () => {
	const page = await openedBoard();
	assert.deepEqual([pressed("j"), pressed("j"), pressed("j"), pressed("k")], ["a1", "a2", "c1", "a2"]);
	const { activeElement } = document;
	assert.ok(activeElement instanceof HTMLElement);
	activeElement.blur();
	assert.equal(pressed("k"), "d2");
	assert.deepEqual(hubCalls(page), []);
});
