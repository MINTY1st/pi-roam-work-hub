// Cards dragged to another column with the mouse. No layout here: the test says what the pointer is over.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { fireEvent } from "@testing-library/dom";
import type { ProjectId } from "../src/contract.ts";
import {
	becomes,
	cardOf,
	columnOf,
	DRAWER,
	drawn,
	openedBoard,
	press,
	SYNCED,
	served,
	statusLine,
} from "./board-page-kit.ts";
import { aProject, aRun, aTask, task } from "./hub-data.ts";
import { closed, has, hubCalls } from "./web-kit.tsx";

afterEach(async () => {
	Reflect.deleteProperty(document, "elementFromPoint");
	await closed();
});

const TASKS = [aTask("a1"), aTask("b1", { column: "in_progress" }), aTask("c1", { column: "review" })];
const MOUSE = { pointerId: 1, pointerType: "mouse", button: 0, buttons: 1, isPrimary: true };

const columnAt = (column: string, lane = "") =>
	document.querySelector<HTMLElement>(`${lane} [data-hub-column="${column}"]`);

/** Moves the pointer that is down on the card to a point, over the given element. */
async function movedTo(from: Element, over: Element | null, point = { clientX: 300, clientY: 40 }) {
	Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => over });
	fireEvent.pointerMove(from, { ...MOUSE, ...point });
	await drawn();
}

async function pressedOn(target: Element, more: PointerEventInit = {}) {
	fireEvent.pointerDown(target, { ...MOUSE, clientX: 10, clientY: 10, ...more });
	await drawn();
}

const titleOf = (taskId: string) => {
	const title = cardOf(taskId).querySelector<HTMLElement>("[data-hub-task-open]");
	assert.ok(title);
	return title;
};
const DRAG = "[data-hub-dragging], [data-hub-drop], [data-hub-drag-chip], [data-hub-board=dragging]";

test("T217 a card pressed and moved over 6px is dragged, with the column under it marked, and nothing sent", async () => {
	const page = await openedBoard(TASKS);
	const title = titleOf("a1");
	await pressedOn(title);
	assert.ok(!has(DRAG));
	await movedTo(title, columnAt("review"), { clientX: 14, clientY: 14 });
	assert.ok(!has(DRAG), "5.7px is no drag");
	await movedTo(title, columnAt("review"));
	assert.equal(cardOf("a1").dataset.hubDragging, "");
	assert.ok(has('[data-hub-board="dragging"]'));
	assert.equal(columnAt("review")?.dataset.hubDrop, "over");
	assert.equal(columnAt("backlog")?.dataset.hubDrop, "origin");
	assert.equal(document.querySelectorAll('[data-hub-drop="over"]').length, 1);
	const chip = document.querySelector('[data-hub-drag-chip][aria-hidden="true"]');
	assert.equal(chip?.textContent, "TASK-1Task a1");
	await movedTo(title, columnAt("done"));
	assert.equal(columnAt("done")?.dataset.hubDrop, "over");
	assert.equal(columnAt("review")?.dataset.hubDrop, undefined);
	assert.deepEqual(hubCalls(page), []);
});

async function releasedOn(from: Element, over: Element | null) {
	Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => over });
	fireEvent.pointerUp(from, { ...MOUSE, buttons: 0, clientX: 300, clientY: 40 });
	fireEvent.click(from);
	await drawn();
}

async function dragged(taskId: string, over: Element | null) {
	const title = titleOf(taskId);
	await pressedOn(title);
	await movedTo(title, over);
	await releasedOn(title, over);
}
const updates = (page: PageStandIns) =>
	hubCalls(page).map(([method, input]) => {
		assert.equal(method, "updateTask");
		return input;
	});

test("T218 a drop on another column moves the task there once, tells it and opens nothing", async () => {
	const page = await openedBoard(TASKS);
	await dragged("a1", columnAt("review"));
	assert.deepEqual(updates(page), [{ taskId: "a1", column: "review" }]);
	assert.ok(!has(DRAG));
	assert.ok(!has(DRAWER));
	await becomes(statusLine, "Task a1 moved to Review");
	fireEvent.click(titleOf("b1"));
	await becomes(() => has(DRAWER), true);
});

test("T219 a drop on its own column, on none or in another project's lane sends nothing", async () => {
	const other = "project-2" as ProjectId;
	const tasks = [...TASKS, aTask("o1", { projectId: other })];
	const page = await openedBoard(tasks, {}, [aProject(), aProject({ projectId: other, title: "Second" })]);
	const lane = (id: string) => `[data-hub-swimlane="${id}"]`;
	for (const over of [columnAt("backlog", lane("project-1")), document.body, null, columnAt("done", lane(other))]) {
		const title = titleOf("a1");
		await pressedOn(title);
		await movedTo(title, over);
		assert.ok(has("[data-hub-dragging]"));
		assert.ok(!has("[data-hub-drop=over]"));
		await releasedOn(title, over);
		assert.ok(!has(DRAG));
	}
	assert.deepEqual(hubCalls(page), []);
	assert.ok(!has(DRAWER));
	await dragged("a1", columnAt("done", lane("project-1")));
	assert.deepEqual(updates(page), [{ taskId: "a1", column: "done" }]);
});

for (const [how, end] of [
	["Escape", () => press("Escape")],
	["a pointercancel", (title: Element) => fireEvent.pointerCancel(title, MOUSE)],
	["a window that loses the focus", () => fireEvent.blur(window)],
] as const) {
	test(`T220 ${how} ends the drag with nothing sent, and the next click opens the task`, async () => {
		const page = await openedBoard(TASKS);
		const title = titleOf("a1");
		await pressedOn(title);
		await movedTo(title, columnAt("review"));
		assert.ok(has(DRAG));
		end(title);
		await drawn();
		assert.ok(!has(DRAG));
		await releasedOn(title, columnAt("review"));
		assert.deepEqual(hubCalls(page), []);
		await pressedOn(title);
		await releasedOn(title, title);
		await becomes(() => has(DRAWER), true);
	});
}

test("T221 a press that hardly moves is a click, and only the mouse's plain press on the card itself drags", async () => {
	const run = aRun({ taskId: task("a1"), prUrl: "https://github.com/acme/app/pull/7", prSync: SYNCED });
	const [first, ...rest] = TASKS;
	assert.ok(first);
	const tasks = [{ ...first, column: "in_progress" as const, sessionId: "session-1" }, ...rest];
	const page = await openedBoard(tasks);
	served(tasks, {}, { devflows: [run] });
	await becomes(() => has("[data-hub-pr]"), true);
	const never = async (target: Element, more: PointerEventInit = {}) => {
		await pressedOn(target, more);
		await movedTo(target, columnAt("review"));
		assert.ok(!has(DRAG));
		fireEvent.pointerUp(target, { ...MOUSE, buttons: 0 });
		await drawn();
	};
	const card = cardOf("a1");
	const within = [...card.querySelectorAll("a, button:not([data-hub-task-open]), [data-hub-pr-fact]")];
	assert.ok(within.length >= 4, `${within.length}`);
	for (const own of within) await never(own);
	const title = titleOf("a1");
	const others = [{ button: 2 }, { ctrlKey: true }, { shiftKey: true }, { metaKey: true }, { altKey: true }];
	for (const more of [...others, { pointerType: "touch" }, { pointerType: "pen" }]) await never(title, more);
	assert.deepEqual(hubCalls(page), []);
	await pressedOn(title);
	await movedTo(title, title, { clientX: 13, clientY: 13 });
	await releasedOn(title, title);
	await becomes(() => has(DRAWER), true);
	await closed();

	const phone = await openedBoard(TASKS, { viewport: PHONE });
	const [shown] = document.querySelectorAll("[data-hub-task-open]");
	assert.ok(shown);
	await never(shown);
	assert.deepEqual(hubCalls(phone), []);
});

test("T222 a drop never starts or decides a run, and the arrow buttons still move with one click", async () => {
	const columns = ["in_progress", "review", "done"] as const;
	const managed = aRun({ taskId: task("a1"), managed: true });
	for (const devflows of [[], [managed]]) {
		const page = await openedBoard(TASKS);
		served(TASKS, {}, { devflows });
		await drawn();
		for (const column of columns) {
			await dragged("a1", columnAt(column));
			await becomes(() => has("[aria-busy]"), false);
		}
		assert.deepEqual(
			updates(page),
			columns.map((column) => ({ taskId: "a1", column })),
		);
		const [button] = cardOf("a1").querySelectorAll("button:not([data-hub-task-open])[aria-label^='Move']");
		assert.ok(button);
		fireEvent.click(button);
		await becomes(() => updates(page).length, 4);
		await closed();
	}
});

test("T223 with empty columns hidden, a drag shows all four to drop on, and its end hides them again", async () => {
	const page = await openedBoard(TASKS);
	const columns = () => document.querySelectorAll("[data-hub-column]").length;
	await page.user.click(page.screen.getByRole("button", { name: "Display" }));
	await page.user.click(await page.screen.findByRole("switch", { name: "Hide empty columns" }));
	await page.user.keyboard("{Escape}");
	await becomes(columns, 3);
	const title = titleOf("a1");
	await pressedOn(title);
	await movedTo(title, title);
	assert.equal(columns(), 4);
	await movedTo(title, columnAt("done"));
	assert.equal(columnAt("done")?.dataset.hubDrop, "over");
	await releasedOn(title, columnAt("done"));
	assert.deepEqual(updates(page), [{ taskId: "a1", column: "done" }]);
	assert.equal(columns(), 3);
});

test("T224 a card waits for its move's answer as busy, a second drag sends nothing, and a refusal shows", async () => {
	const answer = Promise.withResolvers<unknown>();
	const page = await openedBoard(TASKS, { answers: () => answer.promise });
	await dragged("a1", columnAt("review"));
	assert.equal(cardOf("a1").ariaBusy, "true");
	await dragged("b1", columnAt("done"));
	await dragged("a1", columnAt("done"));
	assert.equal(updates(page).length, 1);
	answer.reject(new Error("no"));
	await becomes(() => has("[data-hub-board] [role=alert]"), true);
	assert.equal(columnOf("a1"), "backlog");
	assert.ok(!has("[data-hub-task][aria-busy]"));
});
