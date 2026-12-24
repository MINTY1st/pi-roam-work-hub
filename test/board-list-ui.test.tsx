// The board as a list, and how it shows its tasks: both the owner's choice, kept on the device.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { commandsAt } from "@earendil-works/pi-roam/v1/web/kit";
import { fireEvent } from "@testing-library/dom";
import type { ProjectId } from "../src/contract.ts";
import { DEFAULT_DISPLAY } from "../src/domain/board-display.ts";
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
	SYNCED,
	served,
} from "./board-page-kit.ts";
import { aProject, aRun, aTask, PROJECT, task } from "./hub-data.ts";
import { aHub, closed, has, hubCalls, opened, SidePaneAlone } from "./web-kit.tsx";

afterEach(closed);

const TASKS = [
	aTask("a1", { tags: ["api"], dueDate: "2026-01-05" }),
	aTask("a2", { order: 1 }),
	aTask("c1", { column: "review" }),
];
const all = (selector: string, inside: ParentNode = document) => [...inside.querySelectorAll<HTMLElement>(selector)];
const pick = async (page: PageStandIns, name: string) => {
	await page.user.click(page.screen.getByRole("button", { name }));
	await drawn();
};

test("T225 the board opens as it always was; List has a row for each task under its column, and Board its cards", async () => {
	const page = await openedBoard(TASKS);
	const before = document.querySelector("[data-hub-board]")?.innerHTML;
	assert.equal(all("[data-hub-column]").length, 4);
	assert.match(cardOf("a1").textContent ?? "", /Medium.*Overdue/);
	assert.doesNotMatch(cardOf("a1").textContent ?? "", /api/);
	assert.ok(!has("[data-hub-row]"));

	await pick(page, "List");
	const groups = all("[data-hub-list-group][data-hub-column]").map((group) => [
		group.querySelector("h2")?.textContent,
		all("ul > [data-hub-row]", group).map((row) => row.dataset.hubTask),
	]);
	assert.deepEqual(groups, [
		["Backlog (2)", ["a1", "a2"]],
		["In progress (0)", []],
		["Review (1)", ["c1"]],
		["Done (0)", []],
	]);
	assert.equal(all("[data-hub-task]").length, 3);

	await pick(page, "Board");
	assert.equal(document.querySelector("[data-hub-board]")?.innerHTML, before);
});

const openedList = async (...opening: Parameters<typeof openedBoard>) => {
	const page = await openedBoard(...opening);
	await pick(page, "List");
	return page;
};
const SECOND = "project-2" as ProjectId;
const projects = [aProject(), aProject({ projectId: SECOND, title: "Second" })];

test("T226 a row holds its key, title, priority, due day and moves; its project and run only where they tell something", async () => {
	const page = await openedList(TASKS, {}, projects);
	const text = (taskId: string) => cardOf(taskId).textContent ?? "";
	const row = cardOf("a1");
	assert.equal(row.querySelector("[data-hub-issue-key]")?.textContent, "TASK-1");
	const title = row.querySelector("button[data-hub-task-open]");
	assert.deepEqual(
		[title?.textContent, title?.ariaHasPopup ?? title?.getAttribute("aria-haspopup")],
		["Task a1", "dialog"],
	);
	assert.match(text("a1"), /Medium.*Overdue/);
	assert.match(row.querySelector("[class*=late]")?.textContent ?? "", /Overdue/);
	assert.doesNotMatch(text("a2"), /Due|Overdue/);
	const moves = all("button[aria-label^=Move]", cardOf("c1")).map((button) => button.ariaLabel);
	assert.deepEqual(moves, ["Move Task c1 to In progress", "Move Task c1 to Done"]);
	assert.doesNotMatch(text("a1"), /Search revamp/);
	assert.ok(!has("[data-hub-row] :is([data-hub-execution-state], [data-hub-pr])"));

	await pick(page, "Flat");
	assert.match(text("a1"), /Search revamp/);
	const run = aRun({ taskId: task("a1"), managed: true, executionState: "running", prSync: SYNCED });
	served(TASKS, {}, { projects, devflows: [run] });
	await becomes(() => has('[data-hub-task="a1"] [data-hub-execution-state="running"]'), true);
	assert.equal(all("[data-hub-pr-fact]", cardOf("a1")).length, 2);
	assert.ok(!has('[data-hub-task="a2"] :is([data-hub-execution-state], [data-hub-pr])'));
	await closed();

	const project = await openedBoard(TASKS, { route: { view: "project", projectId: PROJECT, tab: "tasks" } }, projects);
	await pick(project, "List");
	assert.doesNotMatch(text("a1"), /Search revamp/);
});

test("T227 in the list j, k, Enter, the brackets and p work as on the board; left and right do nothing, nor a drag", async () => {
	const page = await openedList(TASKS);
	blurred();
	assert.deepEqual(["j", "j", "j", "k", "k"].map(pressed), ["a1", "a2", "c1", "a2", "a1"]);
	assert.deepEqual(["ArrowDown", "ArrowUp"].map(pressed), ["a2", "a1"]);
	for (const arrow of ["ArrowLeft", "ArrowRight"]) assert.equal(pressed(arrow), "a1");
	const title = cardOf("a1").querySelector<HTMLElement>("[data-hub-task-open]");
	assert.ok(title);
	for (const open of ["{Enter}", " "]) {
		title.focus();
		await page.user.keyboard(open);
		await becomes(drawerTitle, "Task a1");
		await page.user.keyboard("{Escape}");
		await becomes(() => has(DRAWER), false);
	}
	await page.user.click(title);
	await becomes(drawerTitle, "Task a1");
	await page.user.keyboard("{Escape}");
	await becomes(() => has(DRAWER), false);

	await focusCard("a1");
	press("]");
	await drawn();
	served(TASKS, { a1: { column: "in_progress" } });
	await becomes(() => columnOf("a1"), "in_progress");
	assert.equal(focused(), "a1");
	press("[");
	await drawn();
	press("p");
	await drawn();
	assert.deepEqual(
		hubCalls(page).map(([, input]) => input),
		[
			{ taskId: "a1", column: "in_progress" },
			{ taskId: "a1", column: "backlog" },
			{ taskId: "a1", priority: "high" },
		],
	);
	const mouse = { pointerId: 1, pointerType: "mouse", button: 0, buttons: 1 };
	fireEvent.pointerDown(cardOf("a1"), { ...mouse, clientX: 5, clientY: 5 });
	fireEvent.pointerMove(cardOf("a1"), { ...mouse, clientX: 50, clientY: 50 });
	await drawn();
	assert.ok(!has("[data-hub-dragging], [data-hub-drag-chip]"));
});

test("T231 the command switches between Board and List and keeps it; away from the board it has no handler", async () => {
	const toggle = () =>
		commandsAt(document.activeElement).find(({ command }) => command === "minty.work-hub.board-toggle-view");
	await openedBoard(TASKS);
	for (const isList of [true, false, true]) {
		toggle()?.handler.run(undefined);
		await becomes(() => has("[data-hub-row]"), isList);
	}
	assert.match(JSON.stringify(window.localStorage), /list/);
	await closed();
	await opened(aHub({ projects }), { route: { view: "projects" } });
	await drawn();
	assert.equal(toggle(), undefined);
});

const POPUP = "[data-hub-display]";
const openDisplay = async (page: PageStandIns) => {
	await page.user.click(page.screen.getByRole("button", { name: /^Display/ }));
	await becomes(() => has(POPUP), true);
};
const idsIn = (column: string) =>
	all(`[data-hub-board] [data-hub-column="${column}"] [data-hub-task]`).map((one) => one.dataset.hubTask);

test("T228 the order chosen holds in every column and group, calls nothing, and leaves the board beside a chat", async () => {
	const tasks = [
		aTask("low", { priority: "low", order: 0, dueDate: "2027-03-01" }),
		aTask("none", { priority: "urgent", order: 1 }),
		aTask("soon", { priority: "medium", order: 2, dueDate: "2027-01-01" }),
		aTask("high", { priority: "high", order: 3, dueDate: "2027-02-01" }),
	];
	const page = await openedBoard(tasks);
	await openDisplay(page);
	const orders = [
		["Priority", ["none", "high", "soon", "low"]],
		["Due date", ["soon", "high", "low", "none"]],
		["Standard", ["low", "none", "soon", "high"]],
	] as const;
	for (const view of ["Board", "List"]) {
		if (view === "List") await pick(page, "List");
		if (!has(POPUP)) await openDisplay(page);
		for (const [name, expected] of orders) {
			const choice = all(`${POPUP} button`).find((one) => one.textContent === name);
			assert.ok(choice);
			await page.user.click(choice);
			await drawn();
			assert.deepEqual(idsIn("backlog"), expected, `${view} ${name}`);
		}
	}
	assert.deepEqual(hubCalls(page), []);

	await pick(page, "Due date");
	const storage = { ...window.localStorage };
	assert.match(JSON.stringify(storage), /due/);
	await closed();
	await openedBoard(tasks, { address: "/", node: <SidePaneAlone />, storage });
	assert.deepEqual(
		all("[data-hub-side-pane] [data-hub-task]").map((one) => one.dataset.hubTask),
		["low", "none", "soon", "high"],
	);
});

const toggle = async (page: PageStandIns, name: string) => {
	await page.user.click(page.screen.getByRole("switch", { name }));
	await drawn();
};
const displayButton = (page: PageStandIns) => page.screen.getByRole("button", { name: /^Display/ });

test("T229 what a card and a row show can be chosen, empty columns hidden, and all of it put back", async () => {
	const tags = ["one", "two", "three", "four", "five"];
	const page = await openedBoard([aTask("a1", { tags, dueDate: "2026-01-05" }), aTask("c1", { column: "review" })]);
	const text = () => cardOf("a1").textContent ?? "";
	const columns = () => all("[data-hub-column]").map((column) => column.dataset.hubColumn);
	const isMarked = () => [displayButton(page).getAttribute("aria-label"), has("[data-hub-display-changed]")];
	const before = document.querySelector("[data-hub-board]")?.innerHTML;
	assert.deepEqual(isMarked(), ["Display", false]);
	await openDisplay(page);
	await toggle(page, "Priority");
	assert.doesNotMatch(text(), /Medium/);
	assert.deepEqual(isMarked(), ["Display (changed)", true]);
	await toggle(page, "Due date");
	assert.doesNotMatch(text(), /Overdue/);
	await toggle(page, "Tags");
	assert.match(text(), /onetwothree\+2/);
	assert.doesNotMatch(text(), /four/);
	await toggle(page, "Hide empty columns");
	assert.deepEqual(columns(), ["backlog", "review"]);
	await pick(page, "List");
	assert.match(text(), /onetwo\+3/);
	assert.doesNotMatch(text(), /three|Medium|Overdue/);
	assert.deepEqual(columns(), ["backlog", "review"]);
	await pick(page, "Board");
	if (!has(POPUP)) await openDisplay(page);
	await pick(page, "Reset to default");
	assert.deepEqual(isMarked(), ["Display", false]);
	assert.equal(document.querySelector("[data-hub-board]")?.innerHTML, before);
});

test("T230 the view and the display are kept apart, each as version 1; damaged ones open as at first", async () => {
	const page = await openedList(TASKS);
	await openDisplay(page);
	await pick(page, "Due date");
	await toggle(page, "Tags");
	const saved = (name: string) => {
		const key = Object.keys(window.localStorage).find((one) => one.includes(`minty.work-hub.${name}`));
		assert.ok(key, name);
		return { key, record: JSON.parse(window.localStorage.getItem(key) ?? "") };
	};
	const view = saved("board-view");
	const display = saved("board-display");
	const chosen = { ...DEFAULT_DISPLAY, sort: "due", showsTags: true };
	assert.deepEqual([view.record.version, view.record.value], [1, "list"]);
	assert.deepEqual([display.record.version, display.record.value], [1, chosen]);
	await closed();

	const reopened = async (viewValue: unknown, displayValue: unknown) => {
		await openedBoard(TASKS, {
			storage: {
				[view.key]: JSON.stringify({ ...view.record, value: viewValue }),
				[display.key]: JSON.stringify({ ...display.record, value: displayValue }),
			},
		});
		const shown = [has("[data-hub-row]"), /api/.test(cardOf("a1").textContent ?? "")];
		await closed();
		return shown;
	};
	assert.deepEqual(await reopened("list", chosen), [true, true]);
	assert.deepEqual(await reopened("grid", chosen), [false, true]);
	for (const damaged of [{ ...chosen, sort: "size" }, { ...chosen, showsTags: "yes" }, "due", null])
		assert.deepEqual(await reopened("list", damaged), [true, false]);

	const kept = { [view.key]: "{", [display.key]: "{" };
	await opened(aHub({ projects }), { owner: false, storage: kept });
	await drawn();
	assert.deepEqual([window.localStorage.getItem(view.key), window.localStorage.getItem(display.key)], ["{", "{"]);
	assert.ok(!has("[data-hub-view], [data-hub-board]"));
});
