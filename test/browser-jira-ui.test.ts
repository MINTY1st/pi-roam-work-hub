// The hub's cards, drawers, swimlanes, gate and project list in Chromium: what they look like, that nothing overlaps
// or is cut off at both widths, and that what is done in them reaches the server.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import {
	BROWSER_SKIP,
	DESKTOP,
	type OpenedPage,
	PHONE,
	type Viewport,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { PROJECT_TABS, type ProjectTab } from "../src/web/work-hub-route.ts";
import { assertFits, assertQuiet, closed, ENTRY, type Hub, hubOf, look, opened, press } from "./browser-kit.ts";

afterEach(closed);

const TITLE = "Search revamp for everyone who waits too long for their answers";
const SPEC = "Answers in 200 ms";
const TASK = "Build the index";
const PLAN = `${"unbroken-".repeat(20)}\n${"Step\n".repeat(320)}The end`;
const CARD = {
	task: "[data-hub-task]",
	spec: "li[data-hub-spec]",
	adr: "li[data-adr-status]",
	run: "[data-hub-run]",
	project: "li[data-hub-project]",
} as const;

/** Three projects, the last without a task; the first has specs, decisions and a run at its gate. */
async function filled(hub: Hub) {
	const { projectId } = await hub.createProject({ title: TITLE, summary: "Faster answers" }, context);
	const { projectId: other } = await hub.createProject({ title: "Billing" }, context);
	const { projectId: empty } = await hub.createProject({ title: "Nothing yet" }, context);
	await hub.updateProject({ projectId: empty, status: "paused" }, context);
	for (const title of [SPEC, "Survives a restart", "Reads in both languages", "Costs nothing", "Is easy to undo"])
		await hub.putSpec({ projectId, spec: { title, detail: `${title}. `.repeat(40) } }, context);
	for (const status of ["accepted", "proposed"] as const)
		await hub.putAdr(
			{ projectId, adr: { title: `An index, ${status}`, status, context: "Scans are slow" } },
			context,
		);
	const { taskId } = await hub.createTask(
		{ projectId, title: TASK, priority: "high", dueDate: "2030-01-05" },
		context,
	);
	await hub.createTask({ projectId, title: "Measure it", column: "done" }, context);
	await hub.createTask({ projectId: other, title: "Send the bill", column: "in_progress" }, context);
	const { runId } = await hub.createDevflow({ projectId, title: TITLE, preset: "standard" }, context);
	await hub.updateDevflow({ runId, stageSummary: PLAN, gateStatus: "awaiting_approval" }, context);
	return { projectId, other, empty, taskId, runId };
}

async function entered(viewport: Viewport) {
	const started = await opened(viewport);
	const hub = await hubOf(started);
	const ids = await filled(hub);
	await started.browser.click(ENTRY);
	return { started, browser: started.browser, hub, ids };
}

const present = ({ browser }: OpenedPage, selector: string) =>
	browser.wait(`document.querySelector(${JSON.stringify(selector)})`);
const gone = ({ browser }: OpenedPage, selector: string) =>
	browser.wait(`document.querySelector(${JSON.stringify(selector)}) === null`);

/** Opens the first project's page at one of its tabs. */
async function openTab(started: OpenedPage, tab: ProjectTab): Promise<void> {
	await press(started, "Projects");
	await press(started, TITLE);
	await started.browser.click(
		`nav[aria-label="Parts of the project"] a:nth-of-type(${PROJECT_TABS.indexOf(tab) + 1})`,
	);
}

/** Every card `selector` matches has a ground, an edge and round corners as drawn. */
async function assertSurfaces({ browser }: OpenedPage, selector: string): Promise<void> {
	const cards = await browser.evaluate<Record<string, boolean>[]>(`(() => {
		return [...document.querySelectorAll(${JSON.stringify(selector)})].map((one) => {
			const { backgroundColor, borderTopWidth, borderTopStyle, borderTopLeftRadius } = getComputedStyle(one);
			return {
				ground: !["transparent", "rgba(0, 0, 0, 0)"].includes(backgroundColor),
				edge: parseFloat(borderTopWidth) >= 1 && borderTopStyle === "solid",
				round: parseFloat(borderTopLeftRadius) > 0,
			};
		});
	})()`);
	assert.ok(cards.length > 0, selector);
	for (const card of cards) assert.deepEqual(card, { ground: true, edge: true, round: true }, selector);
}

/** No two of the boxes `selector` matches lie over each other. */
async function assertApart({ browser }: OpenedPage, selector: string): Promise<void> {
	const over = await browser.evaluate<number>(`(() => {
		const boxes = [...document.querySelectorAll(${JSON.stringify(selector)})].map((one) => one.getBoundingClientRect());
		return boxes.flatMap((one, index) => boxes.slice(index + 1).filter((next) =>
			one.left < next.right - 1 && next.left < one.right - 1 && one.top < next.bottom - 1 && next.top < one.bottom - 1,
		)).length;
	})()`);
	assert.equal(over, 0, `${selector} overlap`);
}

/** The open drawer lies inside the page, nothing in it is wider than it. */
async function assertDrawerFits({ browser }: OpenedPage, kind: string) {
	const drawer = `[data-hub-drawer="${kind}"]`;
	await browser.settled(drawer);
	const placed = await browser.evaluate<Record<string, boolean>>(`(() => {
		const one = document.querySelector(${JSON.stringify(drawer)});
		const { left, right, bottom } = one.getBoundingClientRect();
		return {
			inside: left >= -1 && right <= innerWidth + 1 && bottom <= innerHeight + 1,
			fits: one.scrollWidth <= one.clientWidth + 1,
		};
	})()`);
	assert.deepEqual(placed, { inside: true, fits: true }, kind);
	return browser.box(drawer);
}

it(
	"T107 every kind of card has a surface, and specs stand three in a row at most",
	{ skip: BROWSER_SKIP },
	async () => {
		const { started, browser } = await entered(DESKTOP);
		await press(started, "Board & timeline");
		await present(started, CARD.task);
		await assertSurfaces(started, CARD.task);
		await assertFits(started, "board");
		await look(started, "jira-desktop-board");
		for (const [tab, kind] of [
			["knowledge", "spec"],
			["adr", "adr"],
			["devflow", "run"],
		] as const) {
			await openTab(started, tab);
			await present(started, CARD[kind]);
			await assertSurfaces(started, CARD[kind]);
			await assertApart(started, CARD[kind]);
			await assertFits(started, tab);
			await look(started, `jira-desktop-${tab}`);
			if (kind !== "spec") continue;
			const columns = await browser.evaluate(
				`new Set([...document.querySelectorAll("${CARD.spec}")].map((one) => one.getBoundingClientRect().left)).size`,
			);
			assert.equal(columns, 3);
		}
		await press(started, "Projects");
		await present(started, CARD.project);
		await assertSurfaces(started, CARD.project);
		await press(started, "Overview");
		await present(started, "[data-hub-metric]");
		await assertSurfaces(started, "[data-hub-metric]");
		await assertFits(started, "overview");
		await look(started, "jira-desktop-overview");
		await assertQuiet(started);
	},
);

it("T108 a card's drawer slides in from the right, and what it changes is saved", { skip: BROWSER_SKIP }, async () => {
	const { started, browser, hub, ids } = await entered(DESKTOP);
	const saved = (wanted: (task: { title: string; column: string }) => boolean) =>
		until(
			hub.snapshot,
			({ tasks }) => tasks.some((task) => task.taskId === ids.taskId && wanted(task)),
			within("the task", context),
		);
	await press(started, "Board & timeline");
	await press(started, TASK);
	const box = await assertDrawerFits(started, "task");
	assert.ok(Math.abs(box.x + box.width - DESKTOP.width) <= 1 && box.x > DESKTOP.width / 3, JSON.stringify(box));
	await look(started, "jira-desktop-task-drawer");
	await browser.click('[data-hub-drawer="task"] [role="combobox"]');
	await press(started, "Review");
	await saved(({ column }) => column === "review");
	await press(started, `Edit ${TASK}`);
	await browser.type('[data-hub-drawer="task"] input[required]', " now");
	await press(started, "Save");
	await saved(({ title }) => title !== TASK && title.includes("now"));
	await browser.wait(`document.querySelector('[data-hub-drawer="task"] form') === null`);
	await browser.escape();
	await gone(started, "[data-hub-drawer]");

	await openTab(started, "knowledge");
	await press(started, SPEC);
	await assertDrawerFits(started, "spec");
	await look(started, "jira-desktop-spec-drawer");
	await press(started, `Edit ${SPEC}`);
	await browser.type('[data-hub-drawer="spec"] textarea', "At the 99th percentile");
	await press(started, "Save");
	await until(
		hub.snapshot,
		({ projects }) => projects.some(({ specs }) => specs.some(({ detail }) => detail.includes("99th percentile"))),
		within("the spec", context),
	);
	await browser.wait(`document.querySelector('[data-hub-drawer="spec"] form') === null`);
	await press(started, "Close");
	await gone(started, "[data-hub-drawer]");
	await assertQuiet(started);
});

it("T109 the board by project has a lane for each with tasks, and a lane folds", { skip: BROWSER_SKIP }, async () => {
	const { started, browser, ids } = await entered(DESKTOP);
	const lane = `[data-hub-swimlane="${ids.projectId}"]`;
	await press(started, "Board & timeline");
	await press(started, "By project");
	await present(started, lane);
	const lanes = await browser.evaluate<string[]>(
		`[...document.querySelectorAll("[data-hub-swimlane]")].map((one) => one.dataset.hubSwimlane).sort()`,
	);
	assert.deepEqual(lanes, [ids.projectId, ids.other].sort());
	await assertApart(started, "[data-hub-swimlane]");
	await assertFits(started, "swimlanes");
	await look(started, "jira-desktop-swimlanes");
	await press(started, `Collapse ${TITLE}`);
	await gone(started, `${lane} [data-hub-task]`);
	await present(started, `[data-hub-swimlane="${ids.other}"] [data-hub-task]`);
	await press(started, `Expand ${TITLE}`);
	await present(started, `${lane} [data-hub-task]`);
	await assertQuiet(started);
});

/** The plan at the gate keeps its lines and scrolls in the one wide pane, which another stage's press swaps. */
async function assertGatePane(started: OpenedPage): Promise<void> {
	const { browser } = started;
	const plan = '[data-hub-step-summary="plan"]';
	await present(started, plan);
	const pane = await browser.evaluate<Record<string, boolean>>(`(() => {
		const one = document.querySelector(${JSON.stringify(plan)});
		one.scrollTop = 80;
		return {
			keepsLines: one.innerText.split("\\n").length > 300,
			scrolls: one.scrollTop === 80,
			isNarrow: one.scrollWidth <= one.clientWidth + 1,
			isWide: one.clientWidth > document.querySelector("${CARD.run}").clientWidth * 0.8,
		};
	})()`);
	assert.deepEqual(pane, { keepsLines: true, scrolls: true, isNarrow: true, isWide: true });
	await assertApart(started, "[data-hub-stage-button]");
	await assertFits(started, "gate");
	await browser.click('[data-hub-stage-button="review"]');
	await present(started, '[data-hub-stage-pane="review"]');
	await gone(started, plan);
	await press(started, "Back to the waiting stage");
	await present(started, plan);
}

it("T110 a gate names its project once, shows a stage at a time, and is approved", { skip: BROWSER_SKIP }, async () => {
	const { started, browser, hub } = await entered(DESKTOP);
	await press(started, "Approval gates");
	await assertGatePane(started);
	const named = await browser.evaluate(
		`document.querySelector("${CARD.run}").innerText.split(${JSON.stringify(TITLE)}).length - 1`,
	);
	assert.equal(named, 1);
	await look(started, "jira-desktop-gate");
	await press(started, "Approve");
	await until(hub.snapshot, ({ devflows }) => devflows[0]?.decisions.length === 1, within("the decision", context));
	await gone(started, "[data-hub-approvals]");
	await assertQuiet(started);
});

it("T111 the projects are searched and filtered in a list that leads to each", { skip: BROWSER_SKIP }, async () => {
	const { started, browser, ids } = await entered(DESKTOP);
	const listed = (...wanted: string[]) =>
		browser.wait(`[...document.querySelectorAll("${CARD.project}")].map((one) => one.dataset.hubProject).sort().join() ===
			${JSON.stringify([...wanted].sort().join())}`);
	await press(started, "Projects");
	await listed(ids.projectId, ids.other, ids.empty);
	const row = `[data-hub-project="${ids.projectId}"]`;
	const words = await browser.text(row);
	for (const said of ["Active", "5 specs", "Tasks done: 1 / 2", "Approvals waiting: 1"])
		assert.ok(words.includes(said), words);
	const bar = await browser.box(`${row} [data-hub-progress="50"]`);
	assert.ok(bar.width > 50 && bar.height > 0, JSON.stringify(bar));
	await assertApart(started, CARD.project);
	await assertFits(started, "projects");
	await look(started, "jira-desktop-projects");
	await press(started, "Paused");
	await listed(ids.empty);
	await press(started, "All");
	await browser.type('main input[type="search"]', "faster");
	await listed(ids.projectId);
	await browser.click(`${row} a`);
	await present(started, CARD.spec);
	await assertQuiet(started);
});

it("T112 on a phone nothing overlaps or is cut off, and drawers open and close", { skip: BROWSER_SKIP }, async () => {
	const { started, browser, ids } = await entered(PHONE);
	await press(started, "Board & timeline");
	// A phone shows one column at a time, the one under way first.
	await press(started, "Backlog (1)");
	await press(started, TASK);
	await assertDrawerFits(started, "task");
	await look(started, "jira-phone-task-drawer");
	await press(started, "Close");
	await gone(started, "[data-hub-drawer]");
	await assertApart(started, CARD.task);
	await assertFits(started, "board");
	await look(started, "jira-phone-board");
	await press(started, "By project");
	await present(started, `[data-hub-swimlane="${ids.projectId}"]`);
	await assertApart(started, "[data-hub-swimlane]");
	await assertFits(started, "swimlanes");
	await look(started, "jira-phone-swimlanes");

	await openTab(started, "knowledge");
	await press(started, SPEC);
	await assertDrawerFits(started, "spec");
	await press(started, "Close");
	await gone(started, "[data-hub-drawer]");
	await assertApart(started, CARD.spec);
	await assertFits(started, "specs");
	await look(started, "jira-phone-specs");

	await press(started, "Approval gates");
	await assertGatePane(started);
	await look(started, "jira-phone-gate");
	await press(started, "Projects");
	await present(started, CARD.project);
	await assertApart(started, CARD.project);
	await assertFits(started, "projects");
	await look(started, "jira-phone-projects");
	await press(started, "Back to chat");
	await browser.wait(`document.querySelector('nav[aria-label="Work Hub views"]') === null`);
	await assertQuiet(started);
});
