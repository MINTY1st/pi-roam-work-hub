import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { commandsAt } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor as eventually, fireEvent, within } from "@testing-library/dom";
import styles from "../src/web/work-hub.module.css";
import { aHub, aProject, aRun, aTask, closed, has, hub, hubCalls, opened, PROJECT, SidePaneAlone } from "./web-kit.tsx";

afterEach(closed);
const waitFor = (verify: () => void) => eventually(verify, { timeout: 3000 });

const detailed = aTask("one", {
	column: "in_progress",
	priority: "high",
	dueDate: "2001-01-01",
	tags: ["speed", "search", "index", "web"],
});
const sample = aHub({ projects: [aProject()], tasks: [detailed, aTask("two")] });
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const textOf = (selector: string) => document.querySelector(selector)?.textContent ?? "";
const first = '[data-hub-task="one"]';

async function chooseView(name: "Board" | "List") {
	const button = all("[data-hub-view] button").find((item) => item.textContent === name);
	assert.ok(button, name);
	fireEvent.click(button);
	await waitFor(() => assert.ok(has(`[data-hub-view="${name.toLowerCase()}"]`)));
}

it("T225 the original board switches to one list group per column and back", async () => {
	const page = await opened(sample);
	await page.screen.findByText(detailed.title);
	assert.equal(all("[data-hub-column]").length, 4);
	assert.match(textOf(first), /High.*2001-01-01/);
	assert.doesNotMatch(textOf(first), /speed/);
	assert.ok(has('[data-hub-view="board"]'));
	await chooseView("List");
	const groups = all("[data-hub-list-group][data-hub-column]");
	assert.deepEqual(
		groups.map((group) => group.querySelector("h2")?.textContent),
		["Backlog (1)", "In progress (1)", "Review (0)", "Done (0)"],
	);
	assert.deepEqual(
		groups.map((group) => group.querySelectorAll("ul > li[data-hub-row]").length),
		[1, 1, 0, 0],
	);
	await chooseView("Board");
	assert.equal(has("[data-hub-row]"), false);
	assert.equal(all("[data-hub-column] [data-hub-task]").length, 2);
});

const toggleCommand = () =>
	commandsAt(document.activeElement).find(({ command }) => command === "minty.work-hub.board-toggle-view");

it("T231 only the active board handles the Board / List command", async () => {
	const page = await opened(sample);
	await page.screen.findByText(detailed.title);
	const command = toggleCommand();
	assert.ok(command);
	command.handler.run(undefined);
	await waitFor(() => assert.ok(has('[data-hub-view="list"]')));
	const key = Object.keys(window.localStorage).find((key) => key.includes("minty.work-hub.board-view"));
	assert.ok(key);
	assert.equal(JSON.parse(window.localStorage.getItem(key) ?? "{}").value, "list");
	await closed();
	await opened(sample, { address: "/", node: <p>Elsewhere</p> });
	assert.equal(toggleCommand(), undefined);
});

it("T226 list rows keep the issue, deadline, moves and execution, naming projects only on the flat global board", async () => {
	const run = aRun({
		taskId: detailed.taskId,
		managed: true,
		executionState: "running",
		prSync: {
			status: "synced",
			checkedAtMs: 1,
			prState: "open",
			isDraft: false,
			ciStatus: "passing",
			checksPassed: 1,
			checksFailed: 0,
			checksPending: 0,
			checksTotal: 1,
			mergeConflict: "unknown",
		},
	});
	const page = await opened(aHub({ ...sample, devflows: [run] }));
	await page.screen.findByText(detailed.title);
	await chooseView("List");
	assert.equal(textOf(`${first} [data-hub-issue-key]`), "TASK-1");
	assert.equal(textOf(`${first} button[data-hub-task-open][aria-haspopup="dialog"]`), detailed.title);
	assert.match(textOf(first), /High/);
	assert.equal(textOf(`${first} .${styles.late}`), "Overdue since 2001-01-01");
	for (const target of ["Backlog", "Review"])
		assert.ok(has(`${first} button[aria-label="Move Task one to ${target}"]`));
	for (const selector of ["[data-hub-execution-state]", "[data-hub-pr-fact]"]) {
		assert.ok(has(`${first} ${selector}`));
		assert.equal(has(`[data-hub-task="two"] ${selector}`), false);
	}
	assert.equal(has(`${first} [data-project-tone]`), false);
	fireEvent.click(page.screen.getByRole("button", { name: "Flat" }));
	await waitFor(() => assert.equal(textOf(`${first} [data-project-tone]`), "Search revamp"));
	await closed();
	const project = await opened(sample, { route: { view: "project", projectId: PROJECT, tab: "tasks" } });
	await project.screen.findByText(detailed.title);
	await chooseView("List");
	assert.ok(has(`${first}[data-hub-row]`));
	assert.equal(has(`${first} [data-project-tone]`), false);
});

type Page = Awaited<ReturnType<typeof opened>>;
async function openDisplay(page: Page) {
	const button = page.screen.queryByRole("button", { name: /^Display/ });
	assert.ok(button, "Display trigger");
	fireEvent.click(button);
	return page.screen.findByRole("dialog", { name: "Display" });
}

async function closeDisplay() {
	fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape", code: "Escape" });
	await waitFor(() => assert.equal(has('[role="dialog"]'), false));
}

it("T228 sorting changes each group locally, leaving the hub and the side pane order alone", async () => {
	const tasks = [
		aTask("none", { priority: "low", order: 1 }),
		aTask("late", { priority: "urgent", order: 2, dueDate: "2027-01-02" }),
		aTask("early", { priority: "high", order: 3, dueDate: "2027-01-01" }),
	];
	const board = aHub({ projects: [aProject()], tasks });
	const page = await opened(board);
	await page.screen.findByText("Task early");
	const order = () => all("[data-hub-task]").map(({ dataset }) => dataset.hubTask);
	const manual = ["none", "late", "early"];
	for (const view of ["Board", "List"] as const) {
		if (view === "List") await chooseView(view);
		assert.deepEqual(order(), manual);
		const menu = await openDisplay(page);
		for (const [name, expected] of [
			["Priority", ["late", "early", "none"]],
			["Due date", ["early", "late", "none"]],
			["Manual", manual],
		] as const) {
			fireEvent.click(within(menu).getByRole("button", { name }));
			await waitFor(() => assert.deepEqual(order(), expected));
		}
		await closeDisplay();
	}
	const menu = await openDisplay(page);
	fireEvent.click(within(menu).getByRole("button", { name: "Priority" }));
	await waitFor(() => assert.equal(order()[0], "late"));
	assert.deepEqual(hubCalls(page), []);
	page.render(<SidePaneAlone />);
	await waitFor(() => assert.ok(has("[data-hub-side-pane] [data-hub-task]")));
	assert.deepEqual(order(), manual);
	assert.equal(has("[data-hub-task-open]"), false);
});

async function toggle(menu: HTMLElement, name: string) {
	const control = within(menu).queryByRole("switch", { name });
	assert.ok(control, name);
	assert.equal(control.getAttribute("aria-label"), name);
	const expected = control.getAttribute("aria-checked") !== "true";
	fireEvent.click(control);
	await waitFor(() => assert.equal(control.getAttribute("aria-checked"), String(expected)));
}

it("T229 Display switches control row and card metadata, empty groups, a change indicator and reset", async () => {
	const page = await opened(sample);
	await page.screen.findByText(detailed.title);
	assert.equal(has("[data-hub-display-changed]"), false);
	const menu = await openDisplay(page);
	for (const name of ["Show priority", "Show due date", "Show tags", "Hide empty columns"]) await toggle(menu, name);
	await closeDisplay();
	assert.ok(
		page.screen.getByRole("button", { name: "Display (changed)" }).querySelector("[data-hub-display-changed]"),
	);
	assert.doesNotMatch(textOf(first), /High|2001-01-01/);
	assert.equal(textOf(`${first} [data-hub-tags]`), "speed, search, index +1");
	assert.equal(all("[data-hub-column]").length, 2);
	await chooseView("List");
	assert.doesNotMatch(textOf(first), /High|2001-01-01/);
	assert.equal(textOf(`${first} [data-hub-tags]`), "speed, search +2");
	assert.equal(all("[data-hub-list-group]").length, 2);
	const settings = await openDisplay(page);
	fireEvent.click(within(settings).getByRole("button", { name: "Reset to defaults" }));
	await waitFor(() => assert.equal(has("[data-hub-display-changed]"), false));
	await closeDisplay();
	assert.ok(page.screen.getByRole("button", { name: "Display" }));
	assert.equal(has("[data-hub-tags]"), false);
	assert.match(textOf(first), /High.*2001-01-01/);
	assert.equal(all("[data-hub-list-group]").length, 4);
	assert.deepEqual(hubCalls(page), []);
});

function stored(slot: string) {
	const key = Object.keys(window.localStorage).find((key) => key.includes(`minty.work-hub.${slot}`));
	assert.ok(key, slot);
	const source = window.localStorage.getItem(key);
	assert.ok(source);
	const record = JSON.parse(source);
	assert.equal(record.version, 1);
	return { key, source, record };
}

it("T230 two version-one slots restore independently and reject unknown choices and invalid types", async () => {
	const page = await opened(sample);
	await page.screen.findByText(detailed.title);
	await chooseView("List");
	const menu = await openDisplay(page);
	await toggle(menu, "Show tags");
	const view = stored("board-view");
	const display = stored("board-display");
	assert.notEqual(view.key, display.key);
	assert.equal(view.record.value, "list");
	assert.equal(display.record.value.showsTags, true);
	await closed();
	const badView = JSON.stringify({ ...view.record, value: "table" });
	const badDisplay = JSON.stringify({ ...display.record, value: { ...display.record.value, showsTags: "yes" } });
	for (const savedView of [view.source, badView]) {
		for (const savedDisplay of [display.source, badDisplay]) {
			const reopened = await opened(sample, { storage: { [view.key]: savedView, [display.key]: savedDisplay } });
			await reopened.screen.findByText(detailed.title);
			assert.equal(has('[data-hub-view="list"]'), savedView === view.source);
			assert.equal(has("[data-hub-tags]"), savedDisplay === display.source);
			assert.equal(has("[data-hub-display-changed]"), savedDisplay === display.source);
			await closed();
		}
	}
});

function CurrentPage() {
	return <PageView current page={usePageView()} />;
}

it("T230 a guest opening the board neither reads nor writes board preferences", async (testing) => {
	const guest = await opened(sample, { owner: false, node: <p>Guest</p> });
	const reads = testing.mock.method(window.Storage.prototype, "getItem");
	const writes = testing.mock.method(window.Storage.prototype, "setItem");
	guest.render(<CurrentPage />);
	await guest.screen.findByText(/not available/i);
	for (const access of [...reads.mock.calls, ...writes.mock.calls]) {
		assert.doesNotMatch(access.arguments[0], /minty\.work-hub\.board-(view|display)/);
	}
	assert.equal(has("[data-hub-view]"), false);
	assert.equal(toggleCommand(), undefined);
});

const keyDown = (key: string, code: string) =>
	fireEvent.keyDown(document.activeElement ?? document.body, { key, code });
const onRow = (name: string) =>
	waitFor(() =>
		assert.ok(document.activeElement?.matches(`[data-hub-task="${name}"][data-hub-row] [data-hub-task-open]`)),
	);

it("T227 list navigation opens the shared drawer and ignores horizontal arrows and drags", async () => {
	const page = await opened(sample);
	await page.screen.findByText(detailed.title);
	await chooseView("List");
	for (const [key, id] of [
		["j", "two"],
		["j", "one"],
		["k", "two"],
	] as const) {
		keyDown(key, `Key${key.toUpperCase()}`);
		await onRow(id);
	}
	for (const direction of ["ArrowRight", "ArrowLeft"]) {
		assert.equal(keyDown(direction, direction), true);
		await onRow("two");
	}
	for (const action of ["{Enter}", " ", "click"]) {
		if (action === "click") await page.user.click(page.screen.getByRole("button", { name: "Task two" }));
		else await page.user.keyboard(action);
		await waitFor(() => assert.match(textOf('[data-hub-drawer="task"]'), /Task two/));
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.equal(has("[data-hub-drawer]"), false));
		await onRow("two");
	}
	const button = page.screen.getByRole("button", { name: "Task two" });
	const mouse = { pointerId: 1, pointerType: "mouse", button: 0, buttons: 1, clientY: 20 };
	fireEvent.pointerDown(button, { ...mouse, clientX: 10 });
	fireEvent.pointerMove(button, { ...mouse, clientX: 70 });
	assert.equal(has("[data-hub-dragging], [data-hub-drag-chip]"), false);
	fireEvent.pointerUp(button, { ...mouse, clientX: 70, buttons: 0 });
	assert.deepEqual(hubCalls(page), []);
});

it("T227 bracket moves follow the row to each new group, then p changes its priority", async () => {
	const page = await opened(sample);
	await page.screen.findByText(detailed.title);
	await chooseView("List");
	page.screen.getByRole("button", { name: detailed.title }).focus();
	await onRow("one");
	const changes = [
		["]", "BracketRight", "move-right", { column: "review" }],
		["[", "BracketLeft", "move-left", { column: "in_progress" }],
		["p", "KeyP", "priority-next", { priority: "urgent" }],
	] as const;
	for (const [index, [key, code, action, change]] of changes.entries()) {
		await waitFor(() =>
			assert.ok(
				commandsAt(document.activeElement).some(({ command }) => command === `minty.work-hub.board-${action}`),
			),
		);
		keyDown(key, code);
		await waitFor(() =>
			assert.deepEqual(hubCalls(page)[index], ["updateTask", { taskId: detailed.taskId, ...change }]),
		);
		const moved = { ...detailed, ...change };
		hub.set(aHub({ projects: sample.projects, tasks: [moved, aTask("two")] }));
		await waitFor(() =>
			assert.ok(
				has(`[data-hub-list-group][data-hub-column="${moved.column}"] ${first}[data-priority="${moved.priority}"]`),
			),
		);
		await onRow("one");
	}
	assert.equal(hubCalls(page).length, 3);
});
