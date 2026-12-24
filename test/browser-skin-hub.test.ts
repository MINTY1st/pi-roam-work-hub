// In Chromium, the hub's four roots, including the ones Pi opens outside the app.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sleep, until } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, PHONE, within } from "@earendil-works/pi-roam/v1/testing";
import type { OperationId } from "../src/contract.ts";
import {
	appearance,
	assertApart,
	assertDrawerFits,
	assertFits,
	assertQuiet,
	assertSideNavigation,
	chatOn,
	closed,
	ENTRY,
	hubOf,
	opened,
	openSession,
	press,
	providerCalls,
	sessionOn,
	shows,
	styleOf,
} from "./browser-kit.ts";

afterEach(closed);

const PROJECT = "Library";
const TASK = "Index the shelves";
const CARD = "[data-hub-task]";
const LANE = "[data-hub-swimlane]";
const COLUMN = "[data-hub-column]";
const DRAWER = "[data-hub-drawer]";
const PAPER = "rgb(238, 239, 241)";
const CLEAR = "rgba(0, 0, 0, 0)";

const visible = ({ browser }: OpenedPage, selector: string) =>
	browser.wait(`document.querySelector(${JSON.stringify(selector)})?.checkVisibility() === true`);
const gone = ({ browser }: OpenedPage, selector: string) =>
	browser.wait(`document.querySelector(${JSON.stringify(selector)}) === null`);

async function board(started: OpenedPage) {
	const hub = await hubOf(started);
	const { projectId } = await hub.createProject({ title: PROJECT, summary: "Find a book" }, context);
	const { taskId } = await hub.createTask({ projectId, title: TASK, priority: "high" }, context);
	await hub.createTask({ projectId, title: "Measure the time" }, context);
	await started.browser.click(ENTRY);
	await press(started, "Board");
	if (await started.browser.evaluate("innerWidth < 768")) await press(started, "Backlog (2)");
	await visible(started, CARD);
	return { hub, projectId, taskId };
}

async function expectStyle(started: OpenedPage, selector: string, expected: Record<string, string>) {
	const actual = await styleOf(started, selector, Object.keys(expected));
	assert.deepEqual(actual, expected, selector);
}

async function assertCard(started: OpenedPage) {
	await expectStyle(started, LANE, { backgroundColor: CLEAR, borderTopWidth: "1px" });
	await expectStyle(started, CARD, {
		backgroundColor: PAPER,
		borderWidth: "1px",
		borderStyle: "solid",
		borderRadius: "8px",
		boxShadow: "none",
	});
	await expectStyle(started, `${CARD} [aria-haspopup="dialog"] span`, { fontSize: "14px", "-webkit-line-clamp": "2" });
	const key = await styleOf(started, "[data-hub-issue-key]", ["fontFamily", "fontSize"]);
	assert.match(key.fontFamily ?? "", /monospace/);
	assert.equal(key.fontSize, "12px");
	const move = `${CARD} button[aria-label^="Move "]`;
	assert.equal(
		await started.browser.evaluate(
			`document.querySelector('${move}').checkVisibility({opacityProperty:true,visibilityProperty:true})`,
		),
		true,
	);
	await expectStyle(started, move, { height: "24px" });
	await expectStyle(started, 'nav[aria-label="Work Hub views"]', { backgroundColor: "rgb(244, 245, 247)" });
}

async function assertColumns({ browser }: OpenedPage) {
	const columns = await browser.evaluate<object[]>(`[...document.querySelectorAll("${COLUMN}")].map(column => {
 const {backgroundColor,borderTopWidth}=getComputedStyle(column);
 const head=column.querySelector("h2");
 const mark=head.querySelector('[aria-hidden=true]');
 return {backgroundColor,borderTopWidth,mark:mark?.getBoundingClientRect().width,
 name:head.innerText.trim(), singleLine:head.getBoundingClientRect().height <= 21};
 })`);
	assert.deepEqual(
		columns,
		["Backlog (2)", "In progress (0)", "Review (0)", "Done (0)"].map((name) => ({
			backgroundColor: CLEAR,
			borderTopWidth: "1px",
			mark: 12,
			name,
			singleLine: true,
		})),
	);
	assert.equal(
		await browser.evaluate(
			`(() => {const grid=document.querySelector("${COLUMN}").parentElement; return grid.scrollWidth<=grid.clientWidth})()`,
		),
		true,
	);
}

it(
	"T182 the board has four quiet columns, marked states and compact, actionable cards",
	{ skip: BROWSER_SKIP },
	async () => {
		const started = await opened(DESKTOP);
		await started.browser.colorScheme("light");
		await board(started);
		await assertColumns(started);
		await assertCard(started);
		for (const mode of ["all", "off"] as const) {
			await appearance(started, mode);
			await exerciseBoard(started);
		}
		await assertQuiet(started);
	},
);

async function exerciseBoard(started: OpenedPage) {
	await assertApart(started, CARD);
	await assertSideNavigation(started, "Board");
	await assertFits(started, "Board");
	await press(started, TASK);
	await assertDrawerFits(started, "task");
	await started.browser.escape();
	await gone(started, DRAWER);
	await press(started, `Move ${TASK} to In progress`);
	await visible(started, `[data-hub-column="in_progress"] ${CARD}`);
	await press(started, `Collapse ${PROJECT}`);
	await gone(started, CARD);
	await press(started, `Expand ${PROJECT}`);
	await started.browser.type('main input[type="search"]', "Index");
	await gone(started, `[data-hub-column="backlog"] ${CARD}`);
	await visible(started, `[data-hub-column="in_progress"] ${CARD}`);
	await press(started, "Clear filters");
	await visible(started, `[data-hub-column="backlog"] ${CARD}`);
	await press(started, `Move ${TASK} to Backlog`);
	await gone(started, `[data-hub-column="in_progress"] ${CARD}`);
}

const RAISED = "rgb(255, 255, 255)";
const MUTED = "rgb(98, 102, 109)";
const ACTION = "rgb(81, 95, 202)";
const METER = '[data-hub-progress="50"]';
const SPEC = "[data-hub-spec]";
const REQUIREMENT = "Fast lookup";

async function assertProject(started: OpenedPage) {
	const { browser } = started;
	await press(started, "Projects");
	await visible(started, METER);
	await expectStyle(started, "[data-hub-project]", {
		backgroundColor: RAISED,
		borderTopWidth: "1px",
		borderRadius: "8px",
		boxShadow: "none",
	});
	await expectStyle(started, `${METER} > div`, { height: "4px" });
	await expectStyle(started, `${METER} > div > div`, { backgroundColor: ACTION });
	assert.equal(await browser.evaluate(`document.querySelector('${METER}').getAttribute('aria-valuetext')`), "50%");
	const percent = await styleOf(started, METER, ["content", "color", "fontSize"], "::after");
	assert.deepEqual(percent, { content: '"50%"', color: MUTED, fontSize: "12px" });
	await press(started, PROJECT);
	await visible(started, SPEC);
	await expectStyle(started, SPEC, {
		backgroundColor: PAPER,
		borderWidth: "1px",
		borderRadius: "8px",
		boxShadow: "none",
	});
	const places = await browser.evaluate<number[]>(
		`[...document.querySelectorAll('${SPEC}')].map(one=>one.getBoundingClientRect().left)`,
	);
	assert.equal(new Set(places).size, 3);
	await assertApart(started, SPEC);
}

async function assertPortal(started: OpenedPage, kind: "task" | "spec", mode: string) {
	const { browser } = started;
	const box = await assertDrawerFits(started, kind);
	assert.ok(box.width < (DESKTOP.width * 2) / 3 && Math.abs(box.x + box.width - DESKTOP.width) <= 1);
	assert.equal(
		await browser.evaluate(`document.querySelector('${DRAWER}').parentElement.closest('[data-hub-skin]') === null`),
		true,
	);
	await expectStyle(started, `${DRAWER}[data-hub-skin="${mode}"]`, { backgroundColor: RAISED });
	await expectStyle(started, `${DRAWER} h2`, { fontSize: "18px", fontWeight: "600" });
	if (kind === "task") {
		await expectStyle(started, `${DRAWER} dt`, { width: "144px", fontSize: "12px", color: MUTED });
		await expectStyle(started, `${DRAWER} dd`, { fontSize: "13px" });
	}
}

async function exerciseDetails(started: OpenedPage, kind: "task" | "spec", mode: string) {
	const { browser } = started;
	const title = kind === "task" ? TASK : REQUIREMENT;
	const words = `Edited ${kind} details`;
	await press(started, title);
	await assertPortal(started, kind, mode);
	await press(started, `Edit ${title}`);
	await browser.type(`${DRAWER} textarea`, words);
	await press(started, "Save");
	await gone(started, `${DRAWER} form`);
	await browser.wait(`document.querySelector('${DRAWER}').innerText.includes(${JSON.stringify(words)})`);
	await browser.escape();
	await gone(started, DRAWER);
	assert.equal(await browser.evaluate("document.activeElement.textContent.trim()"), title);
	await press(started, title);
	await assertDrawerFits(started, kind);
	assert.ok((await browser.text(DRAWER)).includes(words));
	await press(started, `Delete ${title}`);
	await press(started, "Delete");
	await gone(started, DRAWER);
	assert.equal((await browser.text("main")).includes(title), false);
}

for (const mode of ["all", "hub"] as const)
	it(
		`T183 ${mode} gives projects, specifications, decisions and their portal drawers the same layers`,
		{ skip: BROWSER_SKIP },
		async () => {
			const started = await opened(DESKTOP);
			const { hub, projectId } = await board(started);
			await appearance(started, mode);
			await exerciseDetails(started, "task", mode);
			await hub.createTask({ projectId, title: "Ready", column: "done" }, context);
			for (const title of [REQUIREMENT, "Portable", "Offline"])
				await hub.putSpec({ projectId, spec: { title, detail: "" } }, context);
			await hub.putAdr(
				{ projectId, adr: { title: "Local catalog", status: "accepted", context: "Fast lookup" } },
				context,
			);
			await assertProject(started);
			await exerciseDetails(started, "spec", mode);
			await press(started, "Decision log");
			await visible(started, "li[data-adr-status]");
			await expectStyle(started, "li[data-adr-status]", {
				backgroundColor: RAISED,
				borderTopWidth: "1px",
				borderLeftWidth: "2px",
				boxShadow: "none",
			});
			await assertQuiet(started);
		},
	);

const CANVAS = "rgb(251, 251, 251)";
const RUN = "[data-hub-run]";
const INBOX = "[data-hub-gate-request]";

async function assertGate(started: OpenedPage, outer: string) {
	const inside = outer === RUN ? "[data-hub-stage-pane]" : `${outer} > p`;
	const approve = `${outer} form button[type="submit"]`;
	const change = `${outer} form button[data-hierarchy="secondary"]`;
	await visible(started, approve);
	await expectStyle(started, outer, { backgroundColor: RAISED, borderRadius: "12px", borderTopWidth: "1px" });
	await expectStyle(started, inside, { backgroundColor: CANVAS, borderRadius: "8px", borderWidth: "1px" });
	await expectStyle(started, approve, { backgroundColor: ACTION });
	await expectStyle(started, change, {
		backgroundColor: CLEAR,
		borderWidth: "1px",
		borderColor: "rgb(140, 143, 150)",
	});
	const aligned = await started.browser.evaluate(`(() => {
 const button=document.querySelector('${change}');
 const row=button.parentElement;
 return getComputedStyle(row).gap==='8px' && Math.abs(button.getBoundingClientRect().right-row.getBoundingClientRect().right)<=1;
 })()`);
	assert.equal(aligned, true);
}

for (const mode of ["all", "hub"] as const)
	it(
		`T185 ${mode} presents the managed decision in layers and approves exactly once`,
		{ skip: BROWSER_SKIP },
		async () => {
			const started = await opened(DESKTOP, { withProvider: true, isQuick: true });
			const { hub, taskId } = await board(started);
			await appearance(started, mode);
			const { runId } = await hub.startManagedRun(
				{ taskId, goal: "Catalog plan", operationId: "start-catalog" as OperationId },
				context,
			);
			const reached = (state: string) =>
				until(
					hub.snapshot,
					({ devflows }) => devflows.some((run) => run.runId === runId && run.executionState === state),
					within(state, context),
				);
			await reached("awaiting_approval");
			if (mode === "hub") {
				await started.open("/-/~inbox?app=pi.coding.app");
				await started.browser.click("[data-coding-inbox-row]");
				await visible(started, `${INBOX}[data-hub-skin="hub"]`);
				await assertGate(started, INBOX);
			} else {
				await press(started, "Approvals");
				await assertGate(started, RUN);
			}
			await press(started, "Request changes");
			await shows(started, "Write what has to change.");
			assert.deepEqual(await providerCalls(), ["start"]);
			assert.equal(hub.snapshot.value.devflows[0]?.decisions.length, 0);
			await started.browser.type(`${mode === "all" ? RUN : INBOX} form textarea`, "Reviewed.");
			await press(started, "Approve & continue");
			await reached("completed");
			await sleep(400, context);
			assert.equal(hub.snapshot.value.devflows[0]?.decisions.length, 1);
			assert.deepEqual(await providerCalls(), ["start", "approveDesign"]);
			await assertQuiet(started);
		},
	);

const PANE = "[data-hub-side-pane]";
const PANE_HEAD = `${PANE} > :first-child`;
const SCOPE = `${PANE_HEAD} > [role="group"]`;
const TABS = `${PANE_HEAD} [aria-label="Work Hub views"]`;
const PANE_CONTROLS = `${PANE_HEAD} :is(button[aria-pressed],a)`;

async function beside(started: OpenedPage) {
	await started.browser.click('[aria-label="Add a view"]');
	await started.browser.click('[data-coding-add-item="minty.work-hub.side-pane"]');
	await visible(started, PANE);
	await started.browser.settled(PANE);
}

async function assertPane(started: OpenedPage) {
	const { browser } = started;
	const over = await browser.evaluate<string[]>(`(() => {
 const pane=document.querySelector('${PANE}');
 const {left,right}=pane.getBoundingClientRect();
 return [pane,...pane.querySelectorAll('*')].filter(one=>{
 const box=one.getBoundingClientRect();
 return one.checkVisibility() && box.width>1 && (box.left<left-1 || box.right>right+1);
 }).map(one=>one.tagName+" "+one.textContent.slice(0,32));
 })()`);
	assert.deepEqual(over, []);
	await assertFits(started, "side pane");
}

async function assertPaneHead(started: OpenedPage) {
	const { browser } = started;
	await expectStyle(started, PANE, { backgroundColor: CANVAS });
	await expectStyle(started, PANE_HEAD, { backgroundColor: "rgb(244, 245, 247)" });
	await expectStyle(started, `${TABS} button[aria-pressed="true"]`, {
		backgroundColor: "rgba(0, 0, 0, 0.07)",
		borderRadius: "6px",
		fontSize: "12px",
	});
	await expectStyle(started, `${SCOPE} button[aria-pressed="true"]`, {
		color: "rgb(40, 42, 48)",
		borderBottomWidth: "1px",
	});
	const hits = await browser.evaluate<string[]>(`[...document.querySelectorAll('${PANE_CONTROLS}')].map(one=>{
 const {width,height,left,top}=one.getBoundingClientRect();
 const inside=one.contains(document.elementFromPoint(left+width/2,top+height/2));
 return width>=32 && height>=32 && inside ? (one.ariaLabel ?? one.textContent.trim()) : 'unreachable';
 })`);
	assert.deepEqual(hits, ["Board", "Projects", "Approvals1", "Open full Work Hub", "This session", "All"]);
	await assertApart(started, PANE_CONTROLS);
	await assertPane(started);
}

for (const mode of ["all", "hub"] as const)
	it(`T187 ${mode} keeps a two-row, operable hub beside the live chat`, { skip: BROWSER_SKIP }, async () => {
		const started = await opened(DESKTOP, { appearance: mode });
		const { browser } = started;
		const hub = await hubOf(started);
		const session = await sessionOn(started, "Shelf");
		const { projectId } = await hub.createProject({ title: PROJECT }, context);
		await hub.createTask({ projectId, title: TASK, sessionId: session }, context);
		const { projectId: other } = await hub.createProject({ title: "Other" }, context);
		await hub.createTask({ projectId: other, title: "Borrow a book" }, context);
		const { runId } = await hub.createDevflow({ projectId, title: "Library rollout", preset: "standard" }, context);
		await hub.updateDevflow({ runId, stageSummary: "Collect the books", gateStatus: "awaiting_approval" }, context);
		await openSession(started, session);
		await beside(started);
		await visible(started, `${PANE} ${CARD}`);
		await assertPaneHead(started);
		assert.equal(await browser.evaluate(`document.querySelectorAll('${PANE} ${COLUMN}').length`), 1);
		assert.ok(!(await browser.text(PANE)).includes("Borrow a book"));
		await browser.click(`${SCOPE} button:last-child`);
		await press(started, "Borrow a book");
		await assertPortal(started, "task", mode);
		await browser.escape();
		await gone(started, DRAWER);
		await assertApart(started, `${PANE} ${CARD}`);
		await browser.click(`${TABS} button:nth-child(2)`);
		await visible(started, `${PANE} [data-hub-project]`);
		await assertPane(started);
		await browser.click(`${TABS} button:last-child`);
		await visible(started, `${RUN} form`);
		await assertPane(started);
		await press(started, "Approve & continue");
		await until(hub.snapshot, ({ devflows }) => devflows[0]?.decisions.length === 1, within("the decision", context));
		await visible(started, "[data-composer-field]");
		await assertQuiet(started);
	});

async function phoneSwitch(started: OpenedPage) {
	const { browser } = started;
	const controls = "[data-hub-appearance-option]";
	await browser.evaluate(`document.querySelector('[data-hub-appearance]').scrollIntoView({inline:'end'})`);
	const boxes = await browser.evaluate<{ x: number; y: number; right: number }[]>(
		`[...document.querySelectorAll('${controls}')].map(one=>one.getBoundingClientRect().toJSON())`,
	);
	assert.equal(boxes.length, 3);
	assert.equal(new Set(boxes.map((box) => box.y)).size, 1);
	assert.ok(boxes.every((box) => box.x >= 0 && box.right <= PHONE.width));
	await assertApart(started, controls);
	for (const mode of ["hub", "off", "all"] as const) await appearance(started, mode);
}

async function phoneChat(started: OpenedPage) {
	const { browser } = started;
	await expectStyle(started, "[data-message]", { fontSize: "16px" });
	await expectStyle(started, "[data-composer-field]", { borderRadius: "16px", backgroundColor: RAISED });
	await expectStyle(started, "[data-coding-chip]", { height: "36px" });
	await assertApart(started, "[data-coding-strip], [data-composer-field]");
	await assertFits(started, "chat");
	await press(started, "Projects and sessions");
	await visible(started, "[data-coding-item]");
	await browser.settled("[data-coding-rail]");
	await expectStyle(started, "[data-coding-item]", { height: "40px" });
	await assertApart(started, "[data-coding-item]");
	await assertFits(started, "rail");
	await browser.escape();
	await browser.wait(`!document.querySelector('[data-coding-rail]')?.checkVisibility()`);
}

it(
	"T184 the phone keeps Pi's type and touch targets, with the three choices in reach",
	{ skip: BROWSER_SKIP },
	async () => {
		const started = await opened(PHONE, { withChat: true });
		const { browser } = started;
		const { session } = await chatOn(started);
		await phoneChat(started);
		const { hub, projectId } = await board(started);
		const navigation = await browser.box('nav[aria-label="Work Hub views"]');
		assert.ok(navigation.height <= 72, JSON.stringify(navigation));
		await phoneSwitch(started);
		await assertFits(started, "Board");
		await assertApart(started, CARD);
		await expectStyle(started, CARD, { backgroundColor: PAPER, borderRadius: "8px" });
		await press(started, TASK);
		await assertDrawerFits(started, "task");
		await expectStyle(started, DRAWER, { borderTopLeftRadius: "12px", backgroundColor: RAISED });
		await press(started, `Edit ${TASK}`);
		await visible(started, `${DRAWER} textarea`);
		for (const field of ["input[required]", "textarea"])
			await expectStyle(started, `${DRAWER} ${field}`, { fontSize: "16px" });
		await press(started, "Close");
		await gone(started, DRAWER);
		await press(started, "Projects");
		await visible(started, "[data-hub-project]");
		await assertFits(started, "Projects");
		const { runId } = await hub.createDevflow({ projectId, title: "Library rollout", preset: "standard" }, context);
		await hub.updateDevflow({ runId, stageSummary: "Collect the books", gateStatus: "awaiting_approval" }, context);
		await press(started, "Approvals");
		await visible(started, `${RUN} form`);
		await assertFits(started, "Approvals");
		await assertApart(started, `${RUN} form button`);
		await openSession(started, session);
		await beside(started);
		await visible(started, `${PANE} ${CARD}`);
		await assertPane(started);
		await assertApart(started, `${PANE} ${CARD}`);
		await assertQuiet(started);
	},
);

async function standardChrome(started: OpenedPage) {
	const selectors = [
		"[data-title-bar]",
		"[data-coding-sidebar]",
		"[data-pane-tabs]",
		"[data-composer-field]",
		"[data-transcript-answer-foot]",
	];
	await visible(started, "[data-transcript-answer-foot]");
	await started.browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 4, y: 4 });
	await started.browser.settled("[data-composer-field]");
	return Promise.all(
		selectors.map((selector) =>
			styleOf(started, selector, [
				"backgroundColor",
				"color",
				"fontFamily",
				"fontSize",
				"borderRadius",
				"--wh-card",
			]),
		),
	);
}

async function assertWidget(started: OpenedPage, selector: string, size: number, background: string) {
	const style = await styleOf(started, selector, ["fontFamily", "fontSize", "backgroundColor"]);
	assert.equal(style.fontSize, `${size}px`, selector);
	assert.match(style.fontFamily ?? "", /Inter Variable/, selector);
	assert.equal(style.backgroundColor, background, selector);
}

async function assertFields(started: OpenedPage) {
	await assertWidget(started, "main button[data-hierarchy=primary]", 14, ACTION);
	await assertWidget(started, `${CARD} [data-variant]`, 12, "rgba(135, 83, 0, 0.1)");
	await assertWidget(started, "main [role=combobox]", 14, PAPER);
	await press(started, TASK);
	await assertPortal(started, "task", "hub");
	await press(started, `Edit ${TASK}`);
	await visible(started, `${DRAWER} textarea`);
	for (const field of ["input[required]", "textarea", "[role=combobox]"]) {
		await assertWidget(started, `${DRAWER} ${field}`, 14, PAPER);
		await expectStyle(started, `${DRAWER} ${field}`, { color: "rgb(40, 42, 48)" });
	}
	await started.browser.escape();
	await gone(started, DRAWER);
}

it(
	"T181 hub leaves the coding chrome and answer foot standard, but reskins controls in all hub surfaces",
	{ skip: BROWSER_SKIP },
	async () => {
		const started = await opened(DESKTOP, { appearance: "off", withChat: true });
		const { browser } = started;
		const { session } = await chatOn(started);
		const before = await standardChrome(started);
		const { hub, projectId } = await board(started);
		await appearance(started, "hub");
		await expectStyle(started, "[data-hub-skin=hub]:has(>main)", { backgroundColor: CANVAS });
		await assertFields(started);
		await press(started, "Projects");
		await visible(started, "[data-hub-progress]");
		await assertWidget(started, "[data-hub-progress] > span", 14, CLEAR);
		await expectStyle(started, "[data-hub-progress] > div > div", { backgroundColor: ACTION });
		const { runId } = await hub.createDevflow({ projectId, title: "Library rollout", preset: "standard" }, context);
		await hub.updateDevflow(
			{ runId, mustFixCount: 1, stageSummary: "Collect the books", gateStatus: "awaiting_approval" },
			context,
		);
		await press(started, "Approvals");
		await browser.click('[role="checkbox"]');
		await visible(started, '[role="checkbox"][aria-checked="true"]');
		const indicator = await styleOf(started, "[role=checkbox]", ["backgroundColor"], "::before");
		assert.equal(indicator.backgroundColor, ACTION);
		await expectStyle(started, "[role=checkbox]", { color: RAISED, fontSize: "14px" });
		await assertWidget(started, "[data-hub-step-summary]", 13, CLEAR);
		await openSession(started, session);
		assert.deepEqual(await standardChrome(started), before);
		await beside(started);
		await expectStyle(started, `${PANE}[data-hub-skin=hub]`, { backgroundColor: CANVAS });
		await visible(started, `${PANE} ${CARD}`);
		await expectStyle(started, `${PANE} ${CARD}`, { backgroundColor: PAPER });
		await assertQuiet(started);
	},
);
