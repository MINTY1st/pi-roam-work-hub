// The board by keyboard, by drag and as a list, in Chromium on a real server.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, PHONE, within } from "@earendil-works/pi-roam/v1/testing";
import type { TaskId } from "../src/contract.ts";
import type { Task } from "../src/own.ts";
import {
	appearance,
	assertApart,
	assertFits,
	assertQuiet,
	closed,
	dragTo,
	ENTRY,
	type Hub,
	hubOf,
	opened,
	press,
	pressKey,
	providerCalls,
	shot,
	styleOf,
} from "./browser-kit.ts";

afterEach(closed);

const DRAWER = "[data-hub-drawer]";
const SEARCH = 'main input[type="search"]';
const FORM = "main form input[required]";
const WIDE = { ...DESKTOP, width: 1280, height: 800 };
const card = (taskId: TaskId) => `[data-hub-task="${taskId}"]`;
const title = (taskId: TaskId) => `${card(taskId)} [data-hub-task-open]`;
const column = (name: string, lane = "") => `${lane} [data-hub-column="${name}"]`.trim();
const has = ({ browser }: OpenedPage, selector: string) =>
	browser.wait(`document.querySelector(${JSON.stringify(selector)})?.checkVisibility() === true`);
const gone = ({ browser }: OpenedPage, selector: string) =>
	browser.wait(`document.querySelector(${JSON.stringify(selector)}) === null`);
const holdsFocus = ({ browser }: OpenedPage, selector: string) =>
	browser.wait(`document.activeElement?.matches(${JSON.stringify(selector)})`);
const titlesIn = ({ browser }: OpenedPage, selector: string) =>
	browser.evaluate<string[]>(
		`[...document.querySelectorAll(${JSON.stringify(`${selector} [data-hub-task-open]`)})].map((one) => one.innerText)`,
	);

const taskOf = (hub: Hub, taskId: TaskId): Task =>
	hub.snapshot.value.tasks.find((task) => task.taskId === taskId) ?? assert.fail(`no task ${taskId}`);
/** Waits until the server has the task as `isDone` says. */
async function taskIs(hub: Hub, taskId: TaskId, isDone: (task: Task) => boolean): Promise<void> {
	await until(hub.snapshot, () => isDone(taskOf(hub, taskId)), within("the task", context));
}

/** Two projects: four tasks to work on in the first, one in the other's lane. The board shows them. */
async function board(started: OpenedPage) {
	const hub = await hubOf(started);
	const { projectId } = await hub.createProject({ title: "Library" }, context);
	const { projectId: other } = await hub.createProject({ title: "Billing" }, context);
	const make = async (name: string, more: object = {}) =>
		(await hub.createTask({ projectId, title: name, ...more }, context)).taskId;
	const first = await make("Index the shelves", { dueDate: "2030-03-01", tags: ["search", "shelves", "index"] });
	const second = await make("Measure the time", { priority: "high", dueDate: "2030-01-05" });
	const third = await make("Name the authors");
	const moved = await make("Sort the returns", { column: "in_progress" });
	await hub.createTask({ projectId: other, title: "Send the bills" }, context);
	await started.browser.click(ENTRY);
	await press(started, "Board");
	return { hub, projectId, other, first, second, third, moved };
}

/** Closes a popup that is open over the page. */
async function closePopup(started: OpenedPage, selector: string): Promise<void> {
	await started.browser.escape();
	await gone(started, selector);
}

it("T253 real keys step through the cards, open, move and search", { skip: BROWSER_SKIP }, async () => {
	const started = await opened(WIDE);
	const { browser } = started;
	const { hub, first, second } = await board(started);
	await has(started, card(second));
	await browser.click("h1");
	for (const [key, taskId] of [
		["j", first],
		["j", second],
		["k", first],
	] as const) {
		await pressKey(started, key);
		await holdsFocus(started, title(taskId));
		const ring = await styleOf(started, card(taskId), ["outlineStyle", "outlineWidth"]);
		assert.deepEqual(ring, { outlineStyle: "solid", outlineWidth: "2px" });
		assert.equal((await styleOf(started, title(taskId), ["outlineStyle"])).outlineStyle, "none", "one ring, not two");
	}
	await shot(started, "v06-keyboard");
	await browser.enter();
	await browser.settled(DRAWER);
	for (const key of ["j", "]", "c"]) await pressKey(started, key);
	assert.equal(taskOf(hub, first).column, "backlog");
	assert.equal(await browser.evaluate(`document.querySelectorAll("${DRAWER}").length`), 1);
	await browser.escape();
	await gone(started, DRAWER);
	await holdsFocus(started, title(first));
	await pressKey(started, "]");
	await has(started, `${column("in_progress")} ${card(first)}`);
	await holdsFocus(started, title(first));
	assert.equal(taskOf(hub, first).column, "in_progress");
	await pressKey(started, "c");
	await holdsFocus(started, FORM);
	await press(started, "Cancel");
	await gone(started, FORM);
	await pressKey(started, "/");
	await holdsFocus(started, SEARCH);
	for (const key of ["j", "c", "["]) await pressKey(started, key);
	assert.equal(await browser.evaluate(`document.querySelector('${SEARCH}').value`), "jc[");
	assert.equal(taskOf(hub, first).column, "in_progress");
	await assertQuiet(started);
});

it("T254 neither a key nor a drag starts a pipeline with a provider connected", { skip: BROWSER_SKIP }, async () => {
	const started = await opened(WIDE, { withProvider: true, isQuick: true });
	const { browser } = started;
	const { hub, first, second } = await board(started);
	await has(started, card(first));
	await browser.evaluate(`document.querySelector('${title(first)}').focus()`);
	await holdsFocus(started, title(first));
	await pressKey(started, "]");
	await taskIs(hub, first, (task) => task.column === "in_progress");
	await has(started, `${column("in_progress")} ${card(first)}`);
	await dragTo(started, title(first), column("review"));
	await taskIs(hub, first, (task) => task.column === "review");
	await has(started, `${column("review")} ${card(first)}:not([aria-busy])`);
	const { priority } = taskOf(hub, first);
	await browser.evaluate(`document.querySelector('${title(first)}').focus()`);
	await pressKey(started, "p");
	await taskIs(hub, first, (task) => task.priority !== priority);
	const start = `[...document.querySelectorAll('${DRAWER} button')].some((one) => one.innerText.includes("Start pipeline"))`;
	for (const [taskId, starts] of [
		[first, false],
		[second, true],
	] as const) {
		await browser.click(title(taskId));
		await browser.settled(DRAWER);
		assert.equal(await browser.evaluate(start), starts);
		await browser.escape();
		await gone(started, DRAWER);
	}
	assert.equal(hub.snapshot.value.devflows.length, 0);
	// The file of calls comes with the first one.
	await assert.rejects(providerCalls(), { code: "ENOENT" });
	await assertQuiet(started);
});

it("T255 a real drag shows where the card goes, and puts it last there", { skip: BROWSER_SKIP }, async () => {
	const started = await opened(WIDE);
	const { hub, first, projectId } = await board(started);
	await has(started, card(first));
	const lane = `[data-hub-swimlane="${projectId}"]`;
	const target = column("in_progress", lane);
	const before = await styleOf(started, target, ["backgroundColor"]);
	const { updatedAtMs } = taskOf(hub, first);
	await dragTo(started, title(first), column("backlog", lane));
	await gone(started, "[data-hub-drag-chip]");
	assert.equal(taskOf(hub, first).updatedAtMs, updatedAtMs);
	await dragTo(started, title(first), target, async () => {
		await has(started, `${target}[data-hub-drop="over"]`);
		assert.ok(Number((await styleOf(started, card(first), ["opacity"])).opacity) < 0.6);
		const over = await styleOf(started, target, ["backgroundColor", "outlineStyle", "outlineWidth"]);
		assert.deepEqual([over.outlineStyle, over.outlineWidth], ["solid", "2px"]);
		assert.notEqual(over.backgroundColor, before.backgroundColor);
		const chip = await started.browser.text("[data-hub-drag-chip]");
		assert.match(chip, /Index the shelves/);
		await shot(started, "v06-drag");
	});
	await has(started, `${target} ${card(first)}`);
	await gone(started, "[data-hub-drag-chip]");
	assert.deepEqual(await titlesIn(started, target), ["Sort the returns", "Index the shelves"]);
	assert.equal(taskOf(hub, first).column, "in_progress");
	assert.equal(await started.browser.evaluate(`document.querySelector("${DRAWER}")`), null);
	await assertFits(started, "the board after a drop");
	await assertQuiet(started);
});

it("T256 a drag ends at its lane, with Escape, and never begins by touch", { skip: BROWSER_SKIP }, async () => {
	const started = await opened(WIDE);
	const { browser } = started;
	const { hub, first, projectId, other } = await board(started);
	await has(started, card(first));
	const { updatedAtMs } = taskOf(hub, first);
	const target = column("in_progress", `[data-hub-swimlane="${projectId}"]`);
	await dragTo(started, title(first), column("in_progress", `[data-hub-swimlane="${other}"]`), async () => {
		await has(started, "[data-hub-drag-chip]");
		await gone(started, '[data-hub-drop="over"]');
	});
	await dragTo(started, title(first), target, async () => {
		await has(started, `${target}[data-hub-drop="over"]`);
		await browser.escape();
		await gone(started, "[data-hub-drag-chip]");
	});
	await gone(started, "[data-hub-drag-chip]");
	assert.deepEqual([taskOf(hub, first).column, taskOf(hub, first).updatedAtMs], ["backlog", updatedAtMs]);
	assert.equal(await browser.evaluate(`document.querySelector("${DRAWER}")`), null);
	await press(started, "Move Index the shelves to In progress");
	await has(started, `${target} ${card(first)}`);

	await browser.size(PHONE);
	await browser.reload();
	await press(started, "In progress (2)");
	await has(started, card(first));
	const { x: left, y: top, width, height } = await browser.box(title(first));
	await browser.swipe(left + 20, top + height / 2, left + width, top + height / 2);
	assert.equal(await browser.evaluate(`document.querySelector("[data-hub-drag-chip]")`), null);
	assert.equal(taskOf(hub, first).column, "in_progress");
	await browser.click(title(first));
	await browser.settled(DRAWER);
	await browser.escape();
	await gone(started, DRAWER);
	await press(started, "Move Index the shelves to Backlog");
	await taskIs(hub, first, (task) => task.column === "backlog");
	await assertQuiet(started);
});

const rowHeights = ({ browser }: OpenedPage) =>
	browser.evaluate<number[]>(
		`[...document.querySelectorAll("[data-hub-row]")].map((one) => one.getBoundingClientRect().height)`,
	);

/** Presses the switch of that name in the open Display menu. */
async function flip({ browser }: OpenedPage, name: string): Promise<void> {
	await browser.evaluate(`[...document.querySelectorAll('[data-hub-display] [role="switch"]')]
		.find((one) => one.parentElement.innerText.trim() === ${JSON.stringify(name)}).setAttribute("data-test-flip", "")`);
	await browser.click("[data-test-flip]");
	await browser.wait(`document.querySelector("[data-test-flip]").ariaChecked !== null`);
	await browser.evaluate(`document.querySelector("[data-test-flip]").removeAttribute("data-test-flip")`);
}
const groupsShown = ({ browser }: OpenedPage) =>
	browser.evaluate<string[]>(
		`[...document.querySelectorAll("[data-hub-list-group]")].map((one) => one.dataset.hubColumn)`,
	);
const tagsShown = ({ browser }: OpenedPage) =>
	browser.evaluate<boolean>(`document.querySelector("[data-hub-list-group]").innerText.includes("search")`);

/** Each part of a row is beside the others, and inside it. */
async function assertRows(started: OpenedPage): Promise<void> {
	const wide = await started.browser.evaluate(
		`[...document.querySelectorAll("[data-hub-row]")].filter((one) => one.scrollWidth > one.clientWidth + 1).length`,
	);
	assert.equal(wide, 0, "a row is wider than its place");
	await assertApart(started, "[data-hub-row]");
	await assertApart(started, "[data-hub-row]:first-child > *");
	await assertApart(started, "[data-hub-row]:first-child button");
	await assertFits(started, "the list");
}

/** The list by keys: `j`, `Enter`, `]` and `p` do what they do on the board. */
async function exerciseList(started: OpenedPage, hub: Hub, taskId: TaskId): Promise<void> {
	const { browser } = started;
	const { column: before, priority } = taskOf(hub, taskId);
	await browser.evaluate(`document.activeElement?.blur()`);
	await pressKey(started, "j");
	await holdsFocus(started, "[data-hub-row] [data-hub-task-open]");
	await browser.enter();
	await browser.settled(DRAWER);
	await browser.escape();
	await gone(started, DRAWER);
	await browser.evaluate(`document.querySelector('${title(taskId)}').focus()`);
	await pressKey(started, "]");
	await taskIs(hub, taskId, (task) => task.column !== before);
	await has(started, `${card(taskId)}:not([aria-busy])`);
	await holdsFocus(started, title(taskId));
	await pressKey(started, "p");
	await taskIs(hub, taskId, (task) => task.priority !== priority);
	await has(started, `${card(taskId)}:not([aria-busy])`);
}

it("T257 the list has a line per task, keeps its display, and folds on a phone", { skip: BROWSER_SKIP }, async () => {
	const started = await opened(WIDE);
	const { browser } = started;
	const { hub, first, second, third } = await board(started);
	await press(started, "List");
	await has(started, `[data-hub-row]${card(first)}`);
	for (const height of await rowHeights(started)) assert.ok(Math.abs(height - 36) <= 2, `a row of ${height}px`);
	await assertRows(started);
	await shot(started, "v06-list");
	await exerciseList(started, hub, third);

	assert.equal(await tagsShown(started), false);
	await press(started, "Display");
	await browser.settled("[data-hub-display]");
	await shot(started, "v06-display");
	await press(started, "Due date");
	for (const name of ["Tags", "Hide empty columns"]) await flip(started, name);
	await closePopup(started, "[data-hub-display]");
	const inBacklog = `[data-hub-list-group][data-hub-column="backlog"]`;
	await browser.wait(`document.querySelector('${inBacklog} [data-hub-task-open]').innerText === "Measure the time"`);
	await browser.reload();
	await has(started, `[data-hub-row]${card(second)}`);
	assert.equal((await titlesIn(started, inBacklog))[0], "Measure the time");
	await has(started, "[data-hub-display-changed]");
	assert.deepEqual(await groupsShown(started), ["backlog", "in_progress", "backlog"]);
	assert.equal(await tagsShown(started), true);

	await browser.size(PHONE);
	await browser.wait(`innerWidth < 768 && document.querySelector("[data-hub-row]") !== null`);
	await assertRows(started);
	await shot(started, "v06-list-phone");
	await browser.size(WIDE);
	await appearance(started, "off");
	await assertRows(started);
	await exerciseList(started, hub, second);
	await assertQuiet(started);
});
