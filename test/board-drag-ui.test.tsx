import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { fireEvent, waitFor } from "@testing-library/dom";
import type { ProjectId } from "../src/contract.ts";
import { aHub, aProject, aTask, closed, has, hubCalls, opened } from "./web-kit.tsx";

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
