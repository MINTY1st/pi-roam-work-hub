// Where the board's keys are not the board's: in text, with a modifier, under a drawer or a popover.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { fireEvent } from "@testing-library/dom";
import { becomes, cardOf, drawn, focusCard, focused, openedBoard, press } from "./board-page-kit.ts";
import { aHub, aTask, closed, has, hubCalls, opened, SidePaneAlone } from "./web-kit.tsx";

afterEach(closed);

const KEYS = ["j", "k", "c", "/", "[", "]", "p"];
const SHORTCUTS = "[data-hub-shortcuts]";
const TASKS = [aTask("a1"), aTask("b1", { column: "in_progress" }), aTask("c1", { column: "review" })];

/** The keys the page took, of those pressed where the focus is. */
const taken = (keys: readonly string[], more?: KeyboardEventInit) => keys.filter((key) => !press(key, more));

test("T207 in a text field and in an open choice the keys are typed, and the board stays", async () => {
	const page = await openedBoard(TASKS);
	const search = page.screen.getByLabelText("Search tasks");
	await page.user.click(search);
	assert.deepEqual(taken([...KEYS, "?"]), []);
	await page.user.keyboard("jkc/[[]p?");
	assert.equal(search.getAttribute("value"), "jkc/[]p?");
	assert.ok(!has("form"), "no form is open");
	await page.user.clear(search);
	await page.user.click(page.screen.getByRole("button", { name: "New task" }));
	for (const label of [/^Title/, /^Description/]) {
		const field = page.screen.getByLabelText(label);
		await page.user.click(field);
		assert.deepEqual(taken([...KEYS, "?"]), []);
		await page.user.keyboard("jkc/[[]p?");
		assert.ok(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement);
		assert.equal(field.value, "jkc/[]p?");
		assert.ok(document.activeElement === field, "the field keeps the focus");
	}
	const editable = document.createElement("div");
	editable.setAttribute("contenteditable", "true"); // jsdom does not reflect the property
	editable.tabIndex = 0;
	document.querySelector("[data-hub-board]")?.append(editable);
	editable.focus();
	assert.deepEqual(taken([...KEYS, "?"]), []);
	editable.remove();
	const [choice] = page.screen.getAllByRole("combobox", { name: "Priority" });
	assert.ok(choice);
	await page.user.click(choice);
	await page.screen.findByRole("listbox");
	for (const key of [...KEYS, "?"]) press(key);
	await drawn();
	assert.ok(!has(SHORTCUTS));
	assert.equal(focused(), undefined);
	assert.equal(document.querySelectorAll("form").length, 1);
	assert.deepEqual(hubCalls(page), []);
});

test("T208 with Ctrl, Meta or Alt, or while an input method composes, the keys are not the board's", async () => {
	const page = await openedBoard(TASKS);
	await focusCard("b1");
	for (const held of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { isComposing: true }]) {
		assert.deepEqual(taken(KEYS, held), [], JSON.stringify(held));
	}
	await drawn();
	assert.equal(focused(), "b1");
	assert.ok(!has("form"));
	assert.deepEqual(hubCalls(page), []);
});

const TASK_DRAWER = '[data-hub-drawer="task"]';
type Overlay = { readonly shown: string; readonly open: (page: PageStandIns) => Promise<void> };

/** Presses the title of b1, which opens its details. */
const openDetails = (page: PageStandIns) =>
	page.user.click(cardOf("b1").querySelector("[data-hub-task-open]") ?? document.body);

const OVERLAYS: readonly Overlay[] = [
	{ shown: TASK_DRAWER, open: openDetails },
	{
		shown: '[data-hub-drawer="handoff"]',
		open: (page) => page.user.click(page.screen.getByRole("button", { name: "Brief intake" })),
	},
	{
		shown: SHORTCUTS,
		open: (page) => page.user.click(page.screen.getByRole("button", { name: "Keyboard shortcuts" })),
	},
	{
		shown: "[data-hub-display]",
		open: (page) => page.user.click(page.screen.getByRole("button", { name: "Display" })),
	},
];

test("T209 under a drawer, a popover or a question the keys do nothing, and Escape closes the one on top", async () => {
	const page = await openedBoard(TASKS);
	const still = async (shown: string) => {
		await becomes(() => has(shown), true);
		for (const key of KEYS) press(key);
		await drawn();
		assert.equal(focused(), undefined, shown);
		assert.deepEqual(hubCalls(page), [], shown);
		assert.ok(has(shown), shown);
	};
	for (const { shown, open } of OVERLAYS) {
		await focusCard("a1");
		await open(page);
		await still(shown);
		await page.user.keyboard("{Escape}");
		await becomes(() => has(shown), false);
	}
	await openDetails(page);
	await becomes(() => has(TASK_DRAWER), true);
	await page.user.click(await page.screen.findByRole("button", { name: "Delete Task b1" }));
	await becomes(() => document.body.textContent?.includes("is deleted for good"), true);
	await still(TASK_DRAWER);
	await page.user.keyboard("{Escape}");
	await becomes(() => document.body.textContent?.includes("is deleted for good"), false);
	assert.ok(has(TASK_DRAWER));
	await page.user.keyboard("{Escape}");
	await becomes(() => has(TASK_DRAWER), false);
});

test("T215 beside a chat, and for one who is no owner, the board takes no key", async () => {
	const beside = await openedBoard(TASKS, { address: "/", node: <SidePaneAlone /> });
	const card = document.querySelector<HTMLElement>("[data-hub-task]");
	assert.ok(card);
	card.querySelector("button")?.focus();
	assert.deepEqual(taken([...KEYS, "?"]), []);
	fireEvent.pointerDown(card, { button: 0, clientX: 10, clientY: 10, pointerId: 1, pointerType: "mouse" });
	fireEvent.pointerMove(card, { clientX: 90, clientY: 90, pointerId: 1, pointerType: "mouse" });
	await drawn();
	assert.ok(!has("[data-hub-dragging], [data-hub-drop]"));
	assert.deepEqual(hubCalls(beside), []);
	await closed();

	await opened(aHub(), { owner: false });
	await drawn();
	assert.deepEqual(taken([...KEYS, "?"]), []);
	assert.ok(!has("[data-hub-board]"));
});
