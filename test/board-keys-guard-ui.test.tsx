// Where the board's keys are not the board's: in text, with a modifier, under a drawer or a popover.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { drawn, focused, openedBoard, press } from "./board-page-kit.ts";
import { aTask, closed, has, hubCalls } from "./web-kit.tsx";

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
