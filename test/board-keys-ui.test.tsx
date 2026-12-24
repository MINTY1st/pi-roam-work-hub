import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, test } from "node:test";
import { defineFacet, invalid } from "@earendil-works/pi-roam/v1";
import { useMessageText, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { Commands, KeyRules } from "@earendil-works/pi-roam/v1/web/kit";
import { fireEvent, waitFor } from "@testing-library/dom";
import workHubWeb from "../src/web.tsx";
import { aHub, aProject, aRun, aTask, closed, hub, hubCalls, opened } from "./web-kit.tsx";

afterEach(closed);

function BoardCommands() {
	const text = useMessageText();
	const declared = useRegistry(Commands);
	return [...(declared?.values() ?? [])].map(({ value }) =>
		/^minty\.work-hub\.(board-|chat-width)/.test(value.id) ? (
			<span data-command={value.id} key={value.id}>
				{text(value.title)}
			</span>
		) : null,
	);
}

test("T216 eleven localized Work Hub commands use Pi's dispatcher, never global key listeners", async () => {
	for (const file of readdirSync("src", { recursive: true, encoding: "utf8" }).filter((path) =>
		/\.tsx?$/.test(path),
	)) {
		assert.doesNotMatch(
			readFileSync(`src/${file}`, "utf8"),
			/addEventListener\(\s*["']keydown|(?:window|document)\.onkeydown/,
		);
	}
	for (const language of ["en", "ja"]) {
		await opened(aHub(), { language, node: <BoardCommands /> });
		const labels = [...document.querySelectorAll<HTMLElement>("[data-command]")];
		assert.equal(labels.length, 11);
		assert.equal(new Set(labels.map((label) => label.dataset.command)).size, 11);
		for (const label of labels) assert.match(label.textContent ?? "", /^Work Hub: .+/);
		await closed();
	}
});

const sample = () =>
	aHub({
		projects: [aProject()],
		tasks: [aTask("one"), aTask("two", { order: 1 }), aTask("three", { column: "review" })],
	});
const focused = () => document.activeElement?.closest<HTMLElement>("[data-hub-task]")?.dataset.hubTask;
const press = (key: string, code: string, more: KeyboardEventInit = {}) =>
	fireEvent.keyDown(document.activeElement ?? document.body, { key, code, ...more });
const onTask = async (name: string) => {
	await waitFor(() => assert.equal(focused(), name), { timeout: 500 });
	assert.ok(document.activeElement?.matches("button[data-hub-task-open]"));
};

async function openBoard() {
	const page = await opened(sample());
	await page.screen.findByRole("button", { name: "Task one" });
	return page;
}

test("T202 j and k start at either end of the visible tasks and only move focus", async () => {
	const page = await openBoard();
	for (const [key, name] of [
		["j", "one"],
		["j", "two"],
		["k", "one"],
	] as const) {
		press(key, `Key${key.toUpperCase()}`);
		await onTask(name);
	}
	if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
	press("k", "KeyK");
	await onTask("three");
	assert.deepEqual(hubCalls(page), []);
});

test("T203 only a task title consumes an unmodified arrow", async () => {
	const page = await openBoard();
	page.screen.getByRole("button", { name: "Move Task one to In progress" }).focus();
	assert.equal(press("ArrowDown", "ArrowDown"), true);
	press("j", "KeyJ");
	await onTask("one");
	for (const [key, name] of [
		["ArrowDown", "two"],
		["ArrowRight", "three"],
		["ArrowLeft", "one"],
		["ArrowDown", "two"],
		["ArrowUp", "one"],
	] as const) {
		assert.equal(press(key, key), false, key);
		await onTask(name);
	}
	assert.equal(press("ArrowDown", "ArrowDown", { shiftKey: true }), true);
	assert.equal(press("ArrowDown", "ArrowDown", { isComposing: true }), true);
	await onTask("one");
});

test("T204 Enter and Space open task details; Escape restores focus for the next j", async () => {
	const page = await openBoard();
	press("j", "KeyJ");
	for (const key of ["{Enter}", " "]) {
		await onTask("one");
		await page.user.keyboard(key);
		await waitFor(
			() => assert.ok(document.querySelector('[data-hub-drawer="task"]')?.textContent?.includes("Task one")),
			{ timeout: 800 },
		);
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.ok(!document.querySelector("[data-hub-drawer]")), { timeout: 800 });
	}
	await onTask("one");
	press("j", "KeyJ");
	await onTask("two");
});

const settled = async (verify: () => void) => waitFor(verify, { timeout: 900 });

test("T205 c focuses the new task, / selects the search and ? returns to its trigger", async () => {
	const page = await openBoard();
	press("c", "KeyC");
	await settled(() => assert.ok(document.activeElement?.matches("form input[required]")));
	assert.ok(document.activeElement === page.screen.getByRole("textbox", { name: /Title/ }));
	await page.user.click(page.screen.getByRole("button", { name: "Cancel" }));
	assert.equal(press("/", "Slash"), false);
	const input = document.querySelector<HTMLInputElement>('input[aria-label="Search tasks"]');
	assert.ok(input && input === document.activeElement);
	assert.equal(input.value, "");
	await page.user.keyboard("Task");
	input.blur();
	press("/", "Slash");
	assert.deepEqual([input.selectionStart, input.selectionEnd], [0, 4]);
	input.blur();
	press("?", "Slash", { shiftKey: true });
	await settled(() => assert.ok(document.querySelector("[data-hub-shortcuts]")));
	await page.user.keyboard("{Escape}");
	await settled(() => assert.ok(!document.querySelector("[data-hub-shortcuts]")));
	await settled(() =>
		assert.ok(document.activeElement === page.screen.getByRole("button", { name: "Keyboard shortcuts" })),
	);
});

const statusText = () => document.querySelector('[data-hub-board-status][role="status"]')?.textContent ?? "";
const right = () => press("]", "BracketRight");
const left = () => press("[", "BracketLeft");

test("T206 brackets send only the new column, announce success, follow the snapshot and stop at edges", async () => {
	const page = await openBoard();
	press("j", "KeyJ");
	await onTask("one");
	left();
	assert.deepEqual(hubCalls(page), []);
	const changes = [
		[right, "in_progress", "In progress"],
		[left, "backlog", "Backlog"],
	] as const;
	for (const [index, [send, column, label]] of changes.entries()) {
		send();
		await settled(() => assert.deepEqual(hubCalls(page)[index], ["updateTask", { taskId: "one", column }]));
		hub.set(aHub({ projects: [aProject()], tasks: [aTask("one", { column }), aTask("end", { column: "done" })] }));
		await settled(() => assert.ok(document.activeElement?.closest(`[data-hub-column="${column}"]`)));
		await onTask("one");
		await settled(() => assert.match(statusText(), new RegExp(`Task one.*${label}`)));
	}
	press("j", "KeyJ");
	await onTask("end");
	right();
	assert.equal(hubCalls(page).length, 2);
});

test("T210 p and Shift+p change just the focused priority and announce the new value", async () => {
	const page = await openBoard();
	press("p", "KeyP");
	assert.deepEqual(hubCalls(page), []);
	press("j", "KeyJ");
	await onTask("one");
	for (const [index, priority] of (["high", "urgent", "low", "urgent"] as const).entries()) {
		const shiftKey = index === 3;
		press(shiftKey ? "P" : "p", "KeyP", { shiftKey });
		await settled(() => assert.deepEqual(hubCalls(page)[index], ["updateTask", { taskId: "one", priority }]));
		await settled(() => assert.match(statusText(), new RegExp(`Task one.*${priority}`, "i")));
		hub.set(aHub({ projects: [aProject()], tasks: [aTask("one", { priority })] }));
		await settled(() => assert.ok(document.activeElement?.closest(`[data-priority="${priority}"]`)));
	}
	assert.equal(hubCalls(page).length, 4);
});

const rebound = defineFacet((_host, self) => {
	const person = new Map([
		["minty.work-hub.board-next", { remove: ["j"], add: ["x"] }],
		["minty.work-hub.board-previous", { remove: ["k"] }],
	]);
	self.contribute(KeyRules, { admin: new Map(), pi: new Map(), person });
});

test("T214 shortcut help lists native and rebound keys and names removed bindings in both languages", async () => {
	for (const [language, unbound, note] of [
		["en", "Unassigned", /Pi Roam settings/],
		["ja", "未割り当て", /Pi Roam の設定/],
	] as const) {
		await opened(sample(), {
			language,
			facets: [
				{ name: "minty.work-hub", facet: workHubWeb },
				{ name: "test.rebound", facet: rebound },
			],
		});
		await settled(() => assert.ok(document.querySelector("[data-hub-board]")));
		press("?", "Slash", { shiftKey: true });
		await settled(() => assert.ok(document.querySelector("[data-hub-shortcuts]")));
		const list = document.querySelector("[data-hub-shortcuts] dl");
		assert.ok(list);
		const keys = [...list.querySelectorAll("kbd")].map((key) => key.textContent);
		for (const key of ["X", unbound, "Enter", "Space", "C", "/", "[", "]", "P", "Escape"])
			assert.ok(keys.includes(key), keys.join(","));
		assert.equal(list.querySelectorAll("dt").length, 12);
		assert.equal(list.querySelectorAll("dd").length, 12);
		assert.match(document.querySelector("[data-hub-shortcuts]")?.textContent ?? "", note);
		await closed();
	}
});

const boardKeys = [
	["j", "KeyJ"],
	["k", "KeyK"],
	["c", "KeyC"],
	["/", "Slash"],
	["[", "BracketLeft"],
	["]", "BracketRight"],
	["p", "KeyP"],
	["?", "Slash"],
] as const;

function typeBoardKeys(modifiers: KeyboardEventInit = {}) {
	for (const [key, code] of boardKeys) press(key, code, { shiftKey: key === "?", ...modifiers });
}

test("T207 search, editable text, task fields and the priority menu own their plain keys", async () => {
	const page = await openBoard();
	const editable = document.createElement("div");
	editable.setAttribute("contenteditable", "true");
	document.querySelector("[data-hub-board]")?.append(editable);
	const search = page.screen.getByRole("searchbox", { name: "Search tasks" });
	for (const field of [search, editable]) {
		field.focus();
		typeBoardKeys();
		assert.ok(document.activeElement === field);
		assert.equal(document.querySelectorAll("form, [data-hub-shortcuts]").length, 0);
	}
	await page.user.type(search, "jkc/[[ ]p?");
	assert.equal(search.getAttribute("value"), "jkc/[ ]p?");
	await page.user.clear(search);
	await page.user.click(page.screen.getByRole("button", { name: "New task" }));
	for (const field of ["Title", "Description"]) {
		const input = page.screen.getByRole("textbox", { name: new RegExp(field) });
		await page.user.type(input, "jkc/[[ ]p?");
		typeBoardKeys();
		assert.ok(document.activeElement === input);
		assert.ok(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement);
		assert.equal(input.value, "jkc/[ ]p?");
	}
	const choice = document.querySelector<HTMLElement>('form [role="combobox"][aria-label="Priority"]');
	assert.ok(choice);
	await page.user.click(choice);
	await settled(() => assert.ok(document.querySelector('[role="listbox"]')));
	typeBoardKeys();
	assert.equal(focused(), undefined);
	assert.ok(!document.querySelector("[data-hub-shortcuts]"));
	assert.ok(document.querySelector('[role="listbox"]'));
	assert.deepEqual(hubCalls(page), []);
});

test("T208 modified presses and both IME signals leave the focused task alone", async () => {
	const page = await openBoard();
	press("j", "KeyJ");
	await onTask("one");
	for (const modifier of [
		{ ctrlKey: true },
		{ altKey: true },
		{ metaKey: true },
		{ isComposing: true },
		{ keyCode: 229 },
	]) {
		for (const [key, code] of boardKeys) {
			assert.equal(press(key, code, { ...modifier, shiftKey: key === "?" }), true, key);
			assert.equal(focused(), "one");
		}
	}
	assert.deepEqual(hubCalls(page), []);
	assert.ok(!document.querySelector("[data-hub-shortcuts], form"));
});

const taskDrawer = '[data-hub-drawer="task"]';
const confirmation = "[data-things-confirm-popover]";

test("T209 dialogs, including a nested deletion prompt, block the underlying Board until Escape", async () => {
	const page = await openBoard();
	const active = async (selector: string) => {
		await settled(() => assert.ok(document.querySelector(selector), selector));
		const before = document.querySelectorAll("form").length;
		typeBoardKeys();
		assert.equal(focused(), undefined, selector);
		assert.ok(!document.activeElement?.matches('input[aria-label="Search tasks"]'));
		assert.equal(document.querySelectorAll("form").length, before);
		assert.deepEqual(hubCalls(page), []);
	};
	const close = async (selector: string) => {
		await page.user.keyboard("{Escape}");
		await settled(() => assert.ok(!document.querySelector(selector), selector));
	};
	await page.user.click(page.screen.getByRole("button", { name: "Task one" }));
	await active(taskDrawer);
	await page.user.click(page.screen.getByRole("button", { name: "Delete Task one" }));
	await active(confirmation);
	await close(confirmation);
	assert.ok(document.querySelector(taskDrawer));
	await close(taskDrawer);
	for (const [label, selector] of [
		["Brief intake", '[data-hub-drawer="handoff"]'],
		["Display", '[role="dialog"][aria-label="Display"]'],
		["Keyboard shortcuts", "[data-hub-shortcuts]"],
	] as const) {
		await page.user.click(page.screen.getByRole("button", { name: label }));
		await active(selector);
		await close(selector);
	}
	assert.deepEqual(hubCalls(page), []);
});

test("T211 pending column and priority changes serialize, reporting refusal without losing focus", async () => {
	for (const send of [right, () => press("p", "KeyP")]) {
		const response = Promise.withResolvers<null>();
		const page = await opened(sample(), { answers: () => response.promise });
		await page.screen.findByText("Task one");
		press("j", "KeyJ");
		await onTask("one");
		send();
		try {
			await settled(() => assert.equal(hubCalls(page).length, 1));
			assert.equal(left(), true);
			assert.equal(right(), true);
			assert.equal(press("p", "KeyP"), true);
		} finally {
			response.reject(invalid("args", "Task update refused"));
		}
		await settled(() =>
			assert.match(document.querySelector("[data-hub-board]")?.textContent ?? "", /Task update refused/),
		);
		await onTask("one");
		assert.equal(hubCalls(page).length, 1);
		assert.equal(statusText(), "");
		await closed();
	}
});

test("T212 cycling edits and navigation on ordinary and managed tasks cannot call a pipeline or sync", async () => {
	const managed = aTask("managed", { column: "review" });
	const page = await opened(
		aHub({
			projects: [aProject()],
			tasks: [aTask("one"), managed],
			devflows: [aRun({ taskId: managed.taskId, managed: true, executionState: "running" })],
		}),
	);
	await page.screen.findByText("Task one");
	const expected: unknown[] = [];
	for (const taskId of ["one", "managed", "one", "managed"]) {
		if (taskId === "managed" || !focused()) press("j", "KeyJ");
		else press("k", "KeyK");
		await onTask(taskId);
		if (taskId === "one") right();
		else left();
		expected.push(["updateTask", { taskId, column: "in_progress" }]);
		await settled(() => assert.deepEqual(hubCalls(page), expected));
		await settled(() => assert.match(statusText(), /In progress/));
		press("p", "KeyP");
		expected.push(["updateTask", { taskId, priority: "high" }]);
		await settled(() => assert.deepEqual(hubCalls(page), expected));
		await settled(() => assert.match(statusText(), /High/));
	}
});
