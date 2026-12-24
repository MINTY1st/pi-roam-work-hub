// The board from the keyboard: the presses go where a browser sends them, to what has the focus.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { fireEvent, waitFor } from "@testing-library/dom";
import { aHub, aProject, aTask, closed, has, hubCalls, opened } from "./web-kit.tsx";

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

const SHORTCUTS = "[data-hub-shortcuts]";
const DRAWER = "[data-hub-drawer]";
const drawerTitle = () => document.querySelector(DRAWER)?.querySelector("h2")?.textContent;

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

test("T203 the arrows go within a column and to the nearest one with cards, and elsewhere stay the page's", async () => {
	const page = await openedBoard();
	const left = ["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft"].map((key) => press(key));
	assert.deepEqual(left, [true, true, true, true], "the browser scrolls while no card has the focus");
	pressed("j");
	assert.deepEqual(
		["ArrowDown", "ArrowDown", "ArrowUp", "ArrowDown", "ArrowRight", "ArrowRight", "ArrowLeft", "ArrowLeft"].map(
			pressed,
		),
		["a2", "a2", "a1", "a2", "c1", "d1", "c1", "a1"],
	);
	assert.equal(press("ArrowDown"), false, "the page doesn't scroll as well");
	assert.equal(press("ArrowDown", { ctrlKey: true }), true);
	document.querySelector<HTMLElement>('[data-hub-task="a1"] [aria-label="Move Task a1 to In progress"]')?.focus();
	assert.equal(press("ArrowDown"), true, "the card's other controls keep their arrows");
	assert.deepEqual(hubCalls(page), []);
});

test("T204 Enter and Space open the card's details, and Escape gives the focus back to it", async () => {
	const page = await openedBoard();
	pressed("j");
	for (const [index, key] of ["{Enter}", " "].entries()) {
		const taskId = ["a1", "a2"][index];
		assert.equal(focused(), taskId);
		await page.user.keyboard(key);
		await waitFor(() => assert.equal(drawerTitle(), `Task ${taskId}`));
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.equal(has(DRAWER), false));
		await waitFor(() => assert.equal(focused(), taskId));
		pressed("j");
	}
	assert.equal(focused(), "c1");
	assert.deepEqual(hubCalls(page), []);
});

const labelled = (label: string) => document.activeElement?.getAttribute("aria-label") === label;

test("T205 c writes a new task, / searches and ? lists the keys", async () => {
	const page = await openedBoard();
	assert.equal(press("c"), false, "the letter isn't typed");
	await waitFor(() => assert.ok(document.activeElement?.matches("form input[required]")));
	assert.equal(document.activeElement, page.screen.getByLabelText(/^Title/));
	document.body.focus();
	assert.ok(document.activeElement instanceof HTMLElement);
	document.activeElement.blur();

	assert.equal(press("/", { code: "Slash" }), false, "the slash is not typed");
	assert.ok(labelled("Search tasks"));
	assert.equal(document.activeElement.getAttribute("value"), "");
	document.activeElement.blur();

	press("?", { shiftKey: true, code: "Slash" });
	await waitFor(() => assert.ok(has(SHORTCUTS)));
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.equal(has(SHORTCUTS), false));
	await waitFor(() => assert.ok(labelled("Keyboard shortcuts")));
	assert.deepEqual(hubCalls(page), []);
});
