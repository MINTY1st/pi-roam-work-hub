import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { invalid } from "@earendil-works/pi-roam/v1";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import { fireEvent, waitFor } from "@testing-library/dom";
import type { ProjectId } from "../src/contract.ts";
import { aHub, aProject, aRun, aTask, closed, has, hubCalls, opened } from "./web-kit.tsx";

afterEach(closed);

const card = '[data-hub-task="one"]';
const title = `${card} [data-hub-task-open]`;
const column = (name: string) => `[data-hub-column="${name}"]`;
const mouse = { button: 0, buttons: 1, pointerType: "mouse", pointerId: 7, clientX: 10, clientY: 16 };
const gesture = '[data-hub-dragging], [data-hub-drop], [data-hub-drag-chip], [data-hub-board="dragging"]';
const settled = (verify: () => void) => waitFor(verify, { timeout: 900 });
const sample = () => aHub({ projects: [aProject()], tasks: [aTask("one"), aTask("two", { column: "review" })] });

function element(selector: string): HTMLElement {
	const match = document.querySelector<HTMLElement>(selector);
	assert.ok(match, selector);
	return match;
}

async function board(snapshot = sample(), options: Parameters<typeof opened>[1] = {}) {
	const page = await opened(snapshot, options);
	await settled(() => assert.ok(has(title)));
	return page;
}

function over(selector: string | null, clientX = 70) {
	Object.defineProperty(document, "elementFromPoint", {
		configurable: true,
		value: () => (selector === null ? null : element(selector)),
	});
	fireEvent.pointerMove(element(title), { ...mouse, clientX });
}

test("T217 only a drag beyond six pixels reveals the source, target and issue preview", async () => {
	const page = await board();
	fireEvent.pointerDown(element(title), mouse);
	over(column("review"), 16);
	assert.equal(has(gesture), false);
	over(column("review"), 17);
	await settled(() => assert.ok(has(`${card}[data-hub-dragging]`)));
	assert.ok(has('[data-hub-board="dragging"]'));
	assert.ok(has(`${column("review")}[data-hub-drop="over"]`));
	assert.ok(has(`${column("backlog")}[data-hub-drop="origin"]`));
	const words = element('[data-hub-drag-chip][aria-hidden="true"]').textContent;
	assert.match(words, /Task one/);
	assert.ok(words.includes(element(`${card} [data-hub-issue-key]`).textContent));
	assert.deepEqual(hubCalls(page), []);
});

const lift = (destination: string | null) => {
	fireEvent.pointerDown(element(title), mouse);
	over(destination);
};
const drop = () => fireEvent.pointerUp(element(title), { ...mouse, buttons: 0, clientX: 70 });
const openedDrawer = () => has('[data-hub-drawer="task"]');

test("T218 drop writes only task and column, clears the preview and consumes one trailing click", async () => {
	const page = await board();
	lift(column("review"));
	await settled(() => assert.ok(has(gesture)));
	drop();
	fireEvent.click(element(title));
	await settled(() => assert.deepEqual(hubCalls(page), [["updateTask", { taskId: "one", column: "review" }]]));
	assert.equal(has(gesture), false);
	assert.equal(openedDrawer(), false);
	await settled(() => assert.match(element("[data-hub-board-status]").textContent, /Task one.*Review/));
	fireEvent.click(element(title));
	await settled(() => assert.ok(openedDrawer()));
});

test("T219 same-column, outside and foreign-lane drops change nothing", async () => {
	const projectId = "second" as ProjectId;
	const page = await board(
		aHub({
			projects: [aProject(), aProject({ projectId, title: "Second" })],
			tasks: [aTask("one"), aTask("two", { projectId })],
		}),
	);
	for (const destination of [column("backlog"), null, `[data-hub-swimlane="second"] ${column("review")}`]) {
		lift(destination);
		await settled(() => assert.ok(has(gesture)));
		assert.equal(has('[data-hub-drop="over"]'), false);
		drop();
		await settled(() => assert.equal(has(gesture), false));
		assert.deepEqual(hubCalls(page), []);
	}
});

test("T220 Escape, pointer cancellation, capture loss and blur abandon only the current gesture", async () => {
	const page = await board();
	for (const cancel of [
		() => fireEvent.keyDown(element(title), { key: "Escape", code: "Escape" }),
		() => fireEvent.pointerCancel(element(title), mouse),
		() => fireEvent.lostPointerCapture(element(title), mouse),
		() => fireEvent.blur(window),
	]) {
		lift(column("review"));
		await settled(() => assert.ok(has(gesture)));
		cancel();
		await settled(() => assert.equal(has(gesture), false));
		drop();
		assert.deepEqual(hubCalls(page), []);
	}
	await page.user.click(element(title));
	await settled(() => assert.ok(openedDrawer()));
});

function withRun() {
	const task = aTask("one", { column: "in_progress", sessionId: "session-42" });
	const run = aRun({
		taskId: task.taskId,
		managed: true,
		executionState: "running",
		prSync: {
			status: "synced",
			checkedAtMs: 1,
			prState: "open",
			isDraft: false,
			ciStatus: "passing",
			checksPassed: 2,
			checksFailed: 0,
			checksPending: 0,
			checksTotal: 2,
			mergeConflict: "unknown",
		},
	});
	return aHub({ projects: [aProject()], tasks: [task], devflows: [run] });
}

async function inertDown(selector: string, extra: Partial<PointerEventInit> = {}) {
	fireEvent.pointerDown(element(selector), { ...mouse, ...extra });
	over(column("review"));
	await new Promise<void>((done) => window.requestAnimationFrame(() => done()));
	assert.equal(has(gesture), false, `${selector} ${JSON.stringify(extra)}`);
	drop();
}

test("T221 links, controls, PR chips, modifiers and non-mouse or narrow gestures never drag", async () => {
	const page = await board(withRun());
	for (const child of ['button[aria-label$="Backlog"]', 'button[aria-label$="Review"]', "a", "[data-hub-pr-fact]"]) {
		await inertDown(`${card} ${child}`);
	}
	for (const extra of [
		{ button: 2 },
		{ metaKey: true },
		{ ctrlKey: true },
		{ shiftKey: true },
		{ altKey: true },
		{ pointerType: "touch" },
		{ pointerType: "pen" },
	])
		await inertDown(title, extra);
	fireEvent.pointerDown(element(title), mouse);
	over(column("review"), 15);
	drop();
	fireEvent.click(element(title));
	await settled(() => assert.ok(openedDrawer()));
	assert.deepEqual(hubCalls(page), []);
	await closed();
	await board(withRun(), { viewport: PHONE });
	await inertDown(title);
});

test("T222 every drop, even for a managed task, is only an edit; arrows still move in one click", async () => {
	for (const snapshot of [sample(), withRun()]) {
		const page = await board(snapshot);
		const destinations = ["in_progress", "review", "done"].filter((name) => name !== snapshot.tasks[0]?.column);
		for (const [index, destination] of destinations.entries()) {
			lift(column(destination));
			drop();
			await settled(() => assert.equal(hubCalls(page).length, index + 1));
			await settled(() => assert.ok(element("[data-hub-board-status]").textContent));
		}
		const button = element(`${card} button[aria-label^="Move Task one"]`);
		await page.user.click(button);
		await settled(() => assert.equal(hubCalls(page).length, destinations.length + 1));
		const next = snapshot.tasks[0]?.column === "backlog" ? "in_progress" : "backlog";
		assert.deepEqual(
			hubCalls(page),
			[...destinations, next].map((column) => ["updateTask", { taskId: "one", column }]),
		);
		await closed();
	}
});

test("T223 dragging temporarily restores all empty drop targets", async () => {
	const page = await board();
	await page.user.click(element("[data-hub-display]"));
	await page.user.click(page.screen.getByRole("switch", { name: "Hide empty columns" }));
	await page.user.keyboard("{Escape}");
	const count = () => document.querySelectorAll("[data-hub-column]").length;
	await settled(() => assert.equal(count(), 2));
	lift(column("backlog"));
	await settled(() => assert.equal(count(), 4));
	over(column("done"));
	await settled(() => assert.ok(has(`${column("done")}[data-hub-drop="over"]`)));
	drop();
	await settled(() => assert.equal(count(), 2));
	await settled(() => assert.deepEqual(hubCalls(page), [["updateTask", { taskId: "one", column: "done" }]]));
});

test("T224 while a drag write is pending no second drag starts; rejection leaves the card in place", async () => {
	const response = Promise.withResolvers<null>();
	const page = await board(sample(), { answers: () => response.promise });
	lift(column("review"));
	drop();
	await settled(() => assert.equal(hubCalls(page).length, 1));
	try {
		await settled(() => assert.ok(has(`${card}[aria-busy="true"]`)));
		fireEvent.pointerDown(element('[data-hub-task="two"] [data-hub-task-open]'), mouse);
		over(column("done"));
		assert.equal(has(gesture), false);
		drop();
	} finally {
		response.reject(invalid("args", "Move refused"));
	}
	await settled(() => assert.match(element("[data-hub-board]").textContent, /Move refused/));
	assert.ok(has(`${column("backlog")} ${card}`));
	assert.equal(has(`${card}[aria-busy="true"]`), false);
	assert.deepEqual(hubCalls(page), [["updateTask", { taskId: "one", column: "review" }]]);
});

test("T220 returning after an uncaptured release outside cannot revive a drag candidate", async () => {
	const page = await board();
	fireEvent.pointerDown(element(title), mouse);
	over(column("review"), 12);
	fireEvent.pointerUp(document.body, { ...mouse, buttons: 0 });
	fireEvent.pointerMove(element(title), { ...mouse, button: -1, buttons: 0, clientX: 70 });
	await new Promise<void>((done) => window.requestAnimationFrame(() => done()));
	assert.equal(has(gesture), false);
	drop();
	assert.deepEqual(hubCalls(page), []);
});
