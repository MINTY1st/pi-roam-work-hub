// The board from the keyboard: the presses go where a browser sends them, to what has the focus.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { ProjectId } from "../src/contract.ts";
import {
	becomes,
	blurred,
	cardOf,
	columnOf,
	DRAWER,
	drawerTitle,
	drawn,
	focusCard,
	focused,
	openedBoard,
	press,
	pressed,
	served,
	statusLine,
	until,
} from "./board-page-kit.ts";
import { aProject, aRun, aTask, closed, has, hubCalls } from "./web-kit.tsx";

afterEach(closed);

const SHORTCUTS = "[data-hub-shortcuts]";

const TASKS = [
	aTask("a1", { order: 0 }),
	aTask("a2", { order: 1 }),
	aTask("c1", { column: "review", order: 0 }),
	aTask("d1", { column: "done", order: 0 }),
	aTask("d2", { column: "done", order: 1 }),
];

test("T202 j and k go through the cards, from the first or the last where none has the focus", async () => {
	const page = await openedBoard(TASKS);
	assert.deepEqual([pressed("j"), pressed("j"), pressed("j"), pressed("k")], ["a1", "a2", "c1", "a2"]);
	const { activeElement } = document;
	assert.ok(activeElement instanceof HTMLElement);
	activeElement.blur();
	assert.equal(pressed("k"), "d2");
	assert.deepEqual(hubCalls(page), []);
});

test("T203 the arrows go within a column and to the nearest one with cards, and elsewhere stay the page's", async () => {
	const page = await openedBoard(TASKS);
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
	const page = await openedBoard(TASKS);
	pressed("j");
	for (const [index, key] of ["{Enter}", " "].entries()) {
		const taskId = ["a1", "a2"][index];
		assert.equal(focused(), taskId);
		await page.user.keyboard(key);
		await becomes(() => drawerTitle(), `Task ${taskId}`);
		await page.user.keyboard("{Escape}");
		await becomes(() => has(DRAWER), false);
		await becomes(() => focused(), taskId);
		pressed("j");
	}
	assert.equal(focused(), "c1");
	assert.deepEqual(hubCalls(page), []);
});

const labelled = (label: string) => document.activeElement?.getAttribute("aria-label") === label;

test("T205 c writes a new task, / searches and ? lists the keys", async () => {
	const page = await openedBoard(TASKS);
	assert.equal(press("c"), false, "the letter isn't typed");
	await until(() => assert.ok(document.activeElement?.matches("form input[required]")));
	assert.equal(document.activeElement, page.screen.getByLabelText(/^Title/));
	document.body.focus();
	assert.ok(document.activeElement instanceof HTMLElement);
	document.activeElement.blur();

	assert.equal(press("/"), false, "the slash is not typed");
	assert.ok(labelled("Search tasks"));
	assert.equal(document.activeElement.getAttribute("value"), "");
	document.activeElement.blur();

	press("?");
	await until(() => assert.ok(has(SHORTCUTS)));
	await page.user.keyboard("{Escape}");
	await becomes(() => has(SHORTCUTS), false);
	await until(() => assert.ok(labelled("Keyboard shortcuts")));
	assert.deepEqual(hubCalls(page), []);
});

test("T206 the brackets move the card one column, and the focus goes with it", async () => {
	const page = await openedBoard(TASKS);
	await focusCard("a1");
	assert.equal(press("["), true, "nothing is before the backlog");
	press("]");
	await becomes(() => hubCalls(page), [["updateTask", { taskId: "a1", column: "in_progress" }]]);
	served(TASKS, { a1: { column: "in_progress" } });
	await becomes(() => columnOf("a1"), "in_progress");
	await becomes(() => focused(), "a1");
	await becomes(() => statusLine(), "Task a1 moved to In progress");
	press("[");
	await becomes(() => hubCalls(page).at(-1), ["updateTask", { taskId: "a1", column: "backlog" }]);
	served(TASKS, {});
	await becomes(() => columnOf("a1"), "backlog");
	await becomes(() => focused(), "a1");
	await focusCard("d2");
	assert.equal(press("]"), true, "nothing is after done");
	await becomes(() => statusLine(), "Task a1 moved to Backlog");
	assert.equal(hubCalls(page).length, 2);
});

test("T210 p raises the card's priority a step, around to low, and Shift+p lowers it", async () => {
	const page = await openedBoard(TASKS);
	assert.deepEqual([press("p"), press("P")], [true, true], "no card has the focus");
	await focusCard("a1");
	const steps = [
		["p", "high", "High"],
		["p", "urgent", "Urgent"],
		["p", "low", "Low"],
		["P", "urgent", "Urgent"],
	] as const;
	for (const [at, [key, priority, name]] of steps.entries()) {
		press(key);
		await becomes(() => hubCalls(page).slice(at), [["updateTask", { taskId: "a1", priority }]]);
		served(TASKS, { a1: { priority } });
		await becomes(() => statusLine(), `Priority of Task a1 is now ${name}`);
		await becomes(() => cardOf("a1").dataset.priority, priority);
		assert.equal(focused(), "a1");
	}
});

test("T211 a press while the answer is out adds no call, and a refusal shows with the focus kept", async () => {
	const answers: PromiseWithResolvers<unknown>[] = [];
	const page = await openedBoard(TASKS, {
		answers: () => {
			const answer = Promise.withResolvers<unknown>();
			answers.push(answer);
			return answer.promise;
		},
	});
	await focusCard("a1");
	for (const [at, first] of ["]", "p"].entries()) {
		press(first);
		await becomes(() => answers.length, at + 1);
		for (const key of ["[", "]", "p", "P"]) press(key);
		await drawn();
		assert.equal(hubCalls(page).length, at + 1, first);
		answers[at]?.reject(new Error("no"));
		await becomes(() => has("[data-hub-board] [role=alert]"), true);
		assert.equal(focused(), "a1");
		assert.equal(columnOf("a1"), "backlog");
		assert.equal(statusLine(), "");
	}
});

test("T212 no run is started, decided, stopped or synced by any row of these keys", async () => {
	const column = "in_progress";
	const tasks = [aTask("a1"), aTask("b1", { column }), aTask("c1", { column: "review" })];
	const run = aRun({ taskId: tasks[1]?.taskId ?? null, managed: true });
	const page = await openedBoard(tasks);
	served(tasks, {}, { devflows: [run] });
	await focusCard("a1");
	for (const key of "]p]pjk[jP]kj[[pj]]p") {
		press(key);
		await drawn();
	}
	const calls = hubCalls(page);
	assert.ok(calls.some(([, input]) => (input as { column?: string }).column === column));
	assert.ok(calls.some(([, input]) => (input as { taskId?: string }).taskId === "b1"));
	assert.deepEqual([...new Set(calls.map(([method]) => method))], ["updateTask"]);
	const given = calls.map(([, input]) =>
		Object.keys(input as object)
			.toSorted()
			.join(),
	);
	assert.deepEqual([...new Set(given)].toSorted(), ["column,taskId", "priority,taskId"]);
});

test("T213 the keys go through what is shown: over lanes, not folded or filtered, one column on a phone", async () => {
	const other = "project-2" as ProjectId;
	const column = "in_progress";
	const tasks = [
		aTask("a1"),
		aTask("a2", { column }),
		aTask("b1", { projectId: other, title: "Another b1" }),
		aTask("b2", { projectId: other, column }),
	];
	const projects = [aProject(), aProject({ projectId: other, title: "Second" })];
	const page = await openedBoard(tasks, {}, projects);
	const walk = (count: number) => Array.from({ length: count }, () => pressed("j"));
	assert.deepEqual(walk(4), ["a1", "a2", "b1", "b2"]);
	const [fold] = page.screen.getAllByRole("button", { name: /^Collapse/ });
	assert.ok(fold);
	await page.user.click(fold);
	blurred();
	assert.deepEqual(walk(3), ["b1", "b2", "b2"]);
	await page.user.type(page.screen.getByLabelText("Search tasks"), "another");
	blurred();
	assert.deepEqual(walk(2), ["b1", "b1"]);
	await closed();

	const cards = ["d1", "d2", "d3"].map((id, order) => aTask(id, { column, order }));
	const phone = await openedBoard([aTask("a1"), ...cards], { viewport: PHONE });
	assert.deepEqual(walk(4), ["d1", "d2", "d3", "d3"]);
	const after = [aTask("a1"), ...cards];
	for (const [from, to] of [
		["d2", "d3"],
		["d3", "d1"],
	] as const) {
		await focusCard(from);
		press("]");
		await drawn();
		const at = after.findIndex(({ taskId }) => taskId === from);
		after.splice(at, 1, aTask(from, { column: "review" }));
		served(after, {});
		await becomes(() => focused(), to);
	}
	assert.equal(hubCalls(phone).length, 2);
});
