// The hub's views as a tracker has them: thin cards, details in a drawer, lanes, one stage at a time, and lists.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { aHub, aProject, aTask, closed, has, hub, hubCalls, opened, PROJECT, task } from "./web-kit.tsx";

afterEach(closed);

const SOON = { timeout: 5000 };
type Page = Awaited<ReturnType<typeof opened>>;

const one = (selector: string) => document.querySelector<HTMLElement>(selector);
const textOf = (selector: string) => one(selector)?.textContent ?? "";
const TASK_DRAWER = '[data-hub-drawer="task"]';

/** Presses the card's title, and answers the drawer it opened. */
async function openDrawer(page: Page, title: string, selector: string) {
	fireEvent.click(await page.screen.findByRole("button", { name: title }));
	await waitFor(() => assert.equal(has(selector), true, `${title} opens ${selector}`), SOON);
	return within(one(selector) ?? document.body);
}
const isClosed = (selector: string) => waitFor(() => assert.equal(has(selector), false, `${selector} closes`), SOON);
const pressEscape = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

/** Picks one of a choice's options. */
async function pick(page: Page, drawer: Pick<Page["screen"], "getByRole">, choice: string, option: string) {
	await page.user.click(drawer.getByRole("combobox", { name: choice }));
	await page.user.click(await page.screen.findByRole("option", { name: option }));
}

const detailed = aTask("one", {
	description: "Read every note once",
	priority: "high",
	tags: ["search", "speed"],
	startDate: "2099-01-01",
	dueDate: "2099-01-31",
	sessionId: "session-42",
});

it("T099 a task's card is thin, and its details open in a drawer that a button and Escape close", async () => {
	const page = await opened(aHub({ projects: [aProject({ briefId: "ABC-01" })], tasks: [detailed] }), {
		route: { view: "board" },
	});
	await page.screen.findByText("Task one");
	const card = '[data-hub-task="one"]';
	assert.equal(textOf(`${card} [data-hub-issue-key]`), "ABC-01 #1");
	assert.equal(one(card)?.dataset.priority, "high");
	assert.match(textOf(`${card} [data-project-tone]`), /Search revamp/);
	for (const words of ["High", "Due 2099-01-31"]) assert.ok(textOf(card).includes(words), words);
	assert.equal(textOf(card).includes("Read every note once"), false);

	const drawer = await openDrawer(page, "Task one", TASK_DRAWER);
	const said = textOf(TASK_DRAWER);
	for (const words of ["ABC-01 #1", "Read every note once", "search", "speed", "2099-01-01 – 2099-01-31"])
		assert.ok(said.includes(words), words);
	assert.match(drawer.getByRole("link", { name: "Search revamp" }).getAttribute("href") ?? "", /project-1/);
	assert.match(drawer.getByRole("link", { name: "Open session" }).getAttribute("href") ?? "", /session-42/);
	fireEvent.click(drawer.getByRole("button", { name: "Close" }));
	await isClosed(TASK_DRAWER);
	await openDrawer(page, "Task one", TASK_DRAWER);
	pressEscape();
	await isClosed(TASK_DRAWER);
	assert.deepEqual(hubCalls(page), []);
});

it("T100 a task's drawer changes its status, saves its form, deletes it after a question, and closes with it", async () => {
	const page = await opened(aHub({ projects: [aProject()], tasks: [detailed, aTask("two")] }), {
		route: { view: "board" },
	});
	let drawer = await openDrawer(page, "Task one", TASK_DRAWER);
	await pick(page, drawer, "Column", "Review");
	await waitFor(
		() => assert.deepEqual(hubCalls(page), [["updateTask", { taskId: task("one"), column: "review" }]]),
		SOON,
	);

	fireEvent.click(drawer.getByRole("button", { name: "Edit Task one" }));
	const form = await drawer.findByRole("form", { name: "Edit Task one" });
	fireEvent.input(within(form).getByRole("textbox", { name: "Title" }), { target: { value: "Task 1" } });
	fireEvent.click(within(form).getByRole("button", { name: "Save" }));
	await waitFor(() => assert.equal(has(`${TASK_DRAWER} form`), false), SOON);
	const [, saved] = hubCalls(page);
	assert.equal(saved?.[0], "updateTask");
	assert.deepEqual(saved?.[1], {
		taskId: task("one"),
		title: "Task 1",
		description: "Read every note once",
		priority: "high",
		startDate: "2099-01-01",
		dueDate: "2099-01-31",
		tags: ["search", "speed"],
		sessionId: "session-42",
	});

	fireEvent.click(drawer.getByRole("button", { name: "Delete Task one" }));
	fireEvent.click(await page.screen.findByRole("button", { name: "Delete" }));
	await isClosed(TASK_DRAWER);
	assert.deepEqual(hubCalls(page)[2], ["deleteTask", { taskId: task("one") }]);

	drawer = await openDrawer(page, "Task two", TASK_DRAWER);
	hub.set(aHub({ projects: [aProject()], tasks: [detailed] }));
	await isClosed(TASK_DRAWER);
});

const SPEC_DRAWER = '[data-hub-drawer="spec"]';
const SPEC = { specId: "spec-1", title: "Answers in 200 ms", detail: "At the 95th percentile\n".repeat(20) };

it("T101 a settled spec's card opens its whole text in a drawer, which edits, deletes and closes", async () => {
	const other = { specId: "spec-2", title: "Works offline", detail: "" };
	const page = await opened(aHub({ projects: [aProject({ specs: [SPEC, other] })] }), {
		route: { view: "project", projectId: PROJECT, tab: "knowledge" },
	});
	let drawer = await openDrawer(page, SPEC.title, SPEC_DRAWER);
	assert.ok(textOf(SPEC_DRAWER).includes(SPEC.detail));
	fireEvent.click(drawer.getByRole("button", { name: `Edit ${SPEC.title}` }));
	const form = within(await drawer.findByRole("form", { name: `Edit ${SPEC.title}` }));
	fireEvent.input(form.getByRole("textbox", { name: "Detail" }), { target: { value: "Always" } });
	fireEvent.click(form.getByRole("button", { name: "Save" }));
	await waitFor(() => assert.equal(has(`${SPEC_DRAWER} form`), false), SOON);
	const spec = { ...SPEC, detail: "Always" };
	assert.deepEqual(hubCalls(page), [["putSpec", { projectId: PROJECT, spec }]]);

	fireEvent.click(drawer.getByRole("button", { name: `Delete ${SPEC.title}` }));
	fireEvent.click(await page.screen.findByRole("button", { name: "Delete" }));
	await isClosed(SPEC_DRAWER);
	assert.deepEqual(hubCalls(page)[1], ["removeSpec", { projectId: PROJECT, specId: "spec-1" }]);

	drawer = await openDrawer(page, other.title, SPEC_DRAWER);
	assert.match(textOf(SPEC_DRAWER), /No detail written/);
	fireEvent.click(drawer.getByRole("button", { name: "Close" }));
	await isClosed(SPEC_DRAWER);
});
