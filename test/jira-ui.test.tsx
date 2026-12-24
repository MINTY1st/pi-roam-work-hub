// The hub's views as a tracker has them: thin cards, details in a drawer, lanes, one stage at a time, and lists.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import type { ProjectId } from "../src/contract.ts";
import { ADR_STATUSES } from "../src/own.ts";
import { hubPath } from "../src/web/hub-kit.tsx";
import { PROJECT_TABS, type WorkHubRoute } from "../src/web/work-hub-route.ts";
import { aHub, aProject, aRun, aTask, closed, has, hub, hubCalls, opened, PROJECT, RUN, task } from "./web-kit.tsx";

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

const lanes = () =>
	[...document.querySelectorAll<HTMLElement>("[data-hub-swimlane]")].map((lane) => lane.dataset.hubSwimlane);

for (const [language, words] of [
	[
		"en",
		{ byProject: "By project", flat: "Flat", fold: "Collapse Beta", unfold: "Expand Beta", clear: "Clear filters" },
	],
	[
		"ja",
		{
			byProject: "案件別",
			flat: "フラット",
			fold: "Beta を折りたたむ",
			unfold: "Beta を展開する",
			clear: "フィルタをクリア",
		},
	],
] as const) {
	it(`T102 the board groups by project: lanes fold, follow the filters, and none is empty (${language})`, async () => {
		const beta = "project-2" as ProjectId;
		const empty = "project-3" as ProjectId;
		const projects = [
			aProject(),
			aProject({ projectId: beta, title: "Beta" }),
			aProject({ projectId: empty, title: "Gamma" }),
		];
		const tasks = [aTask("one"), aTask("two", { projectId: beta, priority: "urgent" })];
		const page = await opened(aHub({ projects, tasks }), { route: { view: "board" }, language });
		const { screen } = page;
		await screen.findByText("Task one");
		const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
		assert.deepEqual(lanes(), []);
		assert.equal(screen.queryByRole("button", { name: words.clear }), null);

		press(words.byProject);
		await waitFor(() => assert.deepEqual(lanes(), [PROJECT, beta]), SOON);
		const lane = `[data-hub-swimlane="${beta}"]`;
		assert.equal(document.querySelectorAll(`${lane} [data-hub-column]`).length, 4);
		assert.equal(has(`${lane} [data-hub-task="two"]`), true);
		press(words.fold);
		await waitFor(() => assert.equal(has(`${lane} [data-hub-column]`), false), SOON);
		press(words.unfold);
		await waitFor(() => assert.equal(has(`${lane} [data-hub-task="two"]`), true), SOON);

		fireEvent.input(screen.getByRole("searchbox"), { target: { value: "task ONE" } });
		await waitFor(() => assert.deepEqual(lanes(), [PROJECT]), SOON);
		press(words.clear);
		await waitFor(() => assert.deepEqual(lanes(), [PROJECT, beta]), SOON);
		assert.equal(screen.queryByRole("button", { name: words.clear }), null);
		const [projectLabel, priorityLabel, urgent] =
			language === "en" ? ["Project", "Priority", "Urgent"] : ["案件", "優先度", "緊急"];
		await pick(page, screen, priorityLabel, urgent);
		await waitFor(() => assert.deepEqual(lanes(), [beta]), SOON);
		press(words.clear);
		await pick(page, screen, projectLabel, "Search revamp");
		await waitFor(() => assert.deepEqual(lanes(), [PROJECT]), SOON);
		press(words.flat);
		await waitFor(() => assert.deepEqual(lanes(), []), SOON);
	});
}

/** The one stage a run's card shows, and what its record says. */
const shownStage = () =>
	[...document.querySelectorAll<HTMLElement>("[data-hub-stage-pane]")].map((pane) => pane.dataset.hubStagePane);
const stageButton = (stage: string) => one(`ol [data-hub-stage-button="${stage}"]`);

it("T103 a run shows one stage's record below its steps: the current one, until another is pressed", async () => {
	const written: Readonly<Record<string, string>> = { design: "The plan\nin lines", implement: "Built it" };
	const stages = aRun().stages.map((stage) => ({ ...stage, summary: written[stage.stage] ?? "" }));
	const run = aRun({ stages, gateStatus: "awaiting_approval" });
	const page = await opened(aHub({ projects: [aProject()], devflows: [run] }), {
		route: { view: "devflow", runId: null },
	});
	const { screen } = page;
	await waitFor(() => assert.deepEqual(shownStage(), ["design"]), SOON);
	assert.equal(stageButton("design")?.getAttribute("aria-pressed"), "true");
	assert.equal(has("ol [data-hub-step-summary]"), false);
	assert.equal(textOf('[data-hub-step-summary="design"]'), written.design);
	assert.equal(screen.queryByRole("button", { name: "Back to the waiting stage" }), null);

	fireEvent.input(screen.getByLabelText(/^Note/), { target: { value: "Shorter" } });
	fireEvent.click(stageButton("implement") ?? document.body);
	await waitFor(() => assert.equal(textOf('[data-hub-step-summary="implement"]'), "Built it"), SOON);
	assert.equal(has('[data-hub-step-summary="design"]'), false);
	assert.equal(stageButton("design")?.getAttribute("aria-pressed"), "false");
	fireEvent.click(stageButton("verify") ?? document.body);
	await waitFor(() => assert.match(textOf('[data-hub-stage-pane="verify"]'), /Nothing recorded/), SOON);
	assert.equal(screen.getByLabelText<HTMLTextAreaElement>(/^Note/).value, "Shorter");
	fireEvent.click(screen.getByRole("button", { name: "Back to the waiting stage" }));
	await waitFor(() => assert.deepEqual(shownStage(), ["design"]), SOON);

	fireEvent.click(stageButton("verify") ?? document.body);
	await waitFor(() => assert.deepEqual(shownStage(), ["verify"]), SOON);
	hub.set(aHub({ projects: [aProject()], devflows: [{ ...run, currentStage: "implement", gateStatus: "running" }] }));
	await waitFor(() => assert.deepEqual(shownStage(), ["implement"]), SOON);
	assert.deepEqual(hubCalls(page), []);
});

it("T104 a run names its project only where that says something new, and never inside the project's page", async () => {
	const linksIn = (selector: string) =>
		[...document.querySelectorAll<HTMLElement>(`${selector} a`)].map((link) => link.textContent?.trim());
	const card = '[data-hub-run="run-1"]';
	const [route, tab] = [
		{ view: "devflow", runId: null },
		{ view: "project", projectId: PROJECT, tab: "devflow" },
	] as const;
	const [other, same] = [aRun(), aRun({ title: "Search revamp" })];
	for (const [devflow, at, links] of [
		[other, route, ["Index rebuild", "Search revamp"]],
		[same, route, ["Search revamp", "Open project"]],
		[other, tab, ["Index rebuild"]],
		[same, tab, ["Search revamp"]],
	] as const) {
		await opened(aHub({ projects: [aProject()], devflows: [devflow] }), { route: at });
		await waitFor(() => assert.equal(has(card), true), SOON);
		assert.deepEqual(linksIn(card), links);
		await closed();
	}
});

const listed = () =>
	[...document.querySelectorAll<HTMLElement>("ul > li[data-hub-project]")].map((row) => row.dataset.hubProject);

for (const [language, words] of [
	[
		"en",
		{
			row: ["Active", "ABC-01", "1 spec", "2 open tasks", "Tasks done: 1 / 3", "Approvals waiting: 1", "Dec"],
			paused: "Paused",
			all: "All",
			links: ["Search revamp", "Tasks", "Pipelines"],
			none: "No project matches.",
		},
	],
	[
		"ja",
		{
			row: ["進行中", "ABC-01", "仕様 1", "未完了タスク 2", "完了タスク：1 / 3", "承認待ち：1", "12"],
			paused: "一時停止",
			all: "すべて",
			links: ["Search revamp", "タスク", "パイプライン"],
			none: "一致する案件はありません。",
		},
	],
] as const) {
	it(`T105 the projects are a list of what each has, how far it is and where to go, searched and filtered (${language})`, async () => {
		const beta = "project-2" as ProjectId;
		const projects = [
			aProject({ briefId: "ABC-01", specs: [SPEC] }),
			aProject({ projectId: beta, title: "Beta", summary: "", status: "paused" }),
		];
		const tasks = [aTask("one", { column: "done" }), aTask("two"), aTask("three")];
		const devflows = [aRun({ gateStatus: "awaiting_approval" })];
		const page = await opened(aHub({ projects, tasks, devflows }), { route: { view: "projects" }, language });
		await waitFor(() => assert.deepEqual(listed(), [PROJECT, beta]), SOON);
		const row = `[data-hub-project="${PROJECT}"]`;
		for (const said of words.row) assert.ok(textOf(row).includes(said), `${said} in ${textOf(row)}`);
		const links = [...document.querySelectorAll<HTMLAnchorElement>(`${row} a`)];
		assert.deepEqual(
			links.map((link) => link.textContent),
			words.links,
		);
		assert.match(links[0]?.href ?? "", /project-1/);
		assert.equal(has(`${row} [data-hub-progress="33"]`), true);
		assert.equal(has(`[data-hub-project="${beta}"] [data-hub-progress]`), false);

		const search = page.screen.getByRole("searchbox");
		for (const [typed, found] of [
			["FASTER", [PROJECT]],
			["abc-01", [PROJECT]],
			["beta", [beta]],
			["", [PROJECT, beta]],
		] as const) {
			fireEvent.input(search, { target: { value: typed } });
			await waitFor(() => assert.deepEqual(listed(), found), SOON);
		}
		fireEvent.click(page.screen.getByRole("button", { name: words.paused }));
		await waitFor(() => assert.deepEqual(listed(), [beta]), SOON);
		fireEvent.input(search, { target: { value: "revamp" } });
		await page.screen.findByText(words.none);
		fireEvent.click(page.screen.getByRole("button", { name: words.all }));
		await waitFor(() => assert.deepEqual(listed(), [PROJECT]), SOON);
	});
}

const VIEWS: readonly WorkHubRoute[] = [
	{ view: "overview" },
	{ view: "projects" },
	...PROJECT_TABS.map((tab) => ({ view: "project", projectId: PROJECT, tab }) as const),
	{ view: "board" },
	{ view: "timeline" },
	{ view: "devflow", runId: null },
	{ view: "devflow", runId: RUN },
	{ view: "handoff" },
];

it("T106 the overview's and the decisions' cards have a surface and their status, and every view leads back to chat", async () => {
	const adrs = ADR_STATUSES.map((status) => ({
		...{ adrId: status, title: status, status, context: "Why", decision: "What", rationale: "", alternatives: "" },
		...{ createdAtMs: 0, updatedAtMs: 0 },
	}));
	const overdue = aTask("late", { dueDate: "2020-01-01" });
	const snapshot = aHub({
		projects: [aProject({ adrs })],
		tasks: [overdue],
		devflows: [aRun({ gateStatus: "changes_requested" })],
	});
	const surfaces = (selector: string) => document.querySelectorAll(`${selector}.surfaceCard`).length;
	await opened(snapshot, { route: { view: "overview" } });
	await waitFor(() => assert.equal(surfaces("[data-hub-metric]"), 4), SOON);
	assert.equal(surfaces('li[data-attention="changes_requested"]'), 1);
	assert.equal(surfaces('li[data-attention="overdue"]'), 1);
	assert.equal(surfaces("li[data-hub-project]"), 1);
	assert.equal(document.querySelectorAll("li[data-hub-count]").length, 4);
	await closed();

	const page = await opened(snapshot, { route: { view: "project", projectId: PROJECT, tab: "adr" } });
	fireEvent.click(await page.screen.findByRole("button", { name: /^Superseded and deprecated/ }));
	for (const status of ADR_STATUSES)
		await waitFor(() => assert.equal(surfaces(`li[data-adr-status="${status}"]`), 1, status), SOON);
	await closed();

	for (const [language, name] of [
		["en", "Back to chat"],
		["ja", "チャットに戻る"],
	] as const)
		for (const route of VIEWS) {
			const { screen } = await opened(snapshot, { route, language });
			assert.ok(await screen.findByRole("link", { name }), `${name} in ${hubPath(route)}`);
			await closed();
		}
});
