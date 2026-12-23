// The hub in Chromium on a real server: an owner's whole way through it at both widths, and that it goes on after the
// page's connection was cut. Runs with `npm run test:browser`; its screenshots go to `PI_ROAM_SHOTS`.
import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import {
	BROWSER_SKIP,
	DESKTOP,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	SHOTS,
	type Viewport,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ProjectId } from "../contract.ts";
import { WorkHubRemote } from "../own.ts";
import { pluginCopy } from "./plugin-copy.ts";

/** Keeps the page's sockets, so a test can cut them. */
const KEEP_SOCKETS = `
	window.testSockets = [];
	window.WebSocket = class extends WebSocket {
		constructor(...given) { super(...given); window.testSockets.push(this); }
	};
`;

const ENTRY = 'a[aria-label^="Work Hub"]';
const TITLE = "Search revamp for everyone who waits too long for their answers";
const NOTES = [
	"## Specs",
	"- Answers in 200 ms",
	"## Decisions",
	"- Use an index: scans are slow",
	"## Tasks",
	"- [ ] Build the index",
	"- [ ] Move the readers",
].join("\n");

let plugin: string | undefined;
let page: OpenedPage | undefined;

afterEach(async () => {
	await page?.close(context);
	page = undefined;
	if (plugin !== undefined) await rm(plugin, { recursive: true, force: true });
	plugin = undefined;
});

async function opened(viewport: Viewport): Promise<OpenedPage> {
	plugin = await pluginCopy();
	const started = await openPage({ plugins: [plugin], as: owner, viewport }, context);
	page = started;
	await started.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: KEEP_SOCKETS });
	await started.open("/");
	await started.browser.wait(`document.querySelector('${ENTRY}')`);
	return started;
}

/** The hub as another page of the same owner holds it. */
async function hubOf({ server }: OpenedPage) {
	const client = await server.client(await owner(server, context), context);
	const hub = client.hold(WorkHubRemote, {}, context);
	await until(hub.snapshot, ({ version }) => version === 1, within("the hub", context));
	return hub;
}
type Hub = Awaited<ReturnType<typeof hubOf>>;

/** Presses the control of that name: a button, a link, a tab. */
async function press({ browser }: OpenedPage, name: string): Promise<void> {
	const find = `[...document.querySelectorAll("button, a, [role=option]")].find((one) =>
		one.checkVisibility() && (one.ariaLabel ?? one.textContent.trim()) === ${JSON.stringify(name)})`;
	await browser.wait(`(() => {
		document.querySelector("[data-test-press]")?.removeAttribute("data-test-press");
		const found = ${find};
		found?.setAttribute("data-test-press", "");
		return found !== undefined && !found.disabled;
	})()`);
	await browser.click("[data-test-press]");
}

const shows = ({ browser }: OpenedPage, words: string) =>
	browser.wait(`document.body.innerText.includes(${JSON.stringify(words)})`);

/** Nothing on the page is wider than the page. */
async function assertFits({ browser }: OpenedPage, where: string): Promise<void> {
	const wide = await browser.evaluate<string[]>(`[...document.querySelectorAll("body, [data-hub-content], main")]
		.filter((one) => one.scrollWidth > one.clientWidth + 1)
		.map((one) => one.tagName + "." + one.className + " " + one.scrollWidth + " > " + one.clientWidth)`);
	assert.deepEqual(wide, [], where);
	assert.equal(await browser.evaluate("document.documentElement.scrollWidth <= innerWidth"), true, where);
}

type Placed = {
	readonly nav: { readonly left: number; readonly right: number; readonly bottom: number; readonly rem: number };
	readonly content: { readonly left: number; readonly top: number };
	readonly direction: string;
	readonly cut: boolean;
};

const placed = ({ browser }: OpenedPage) =>
	browser.evaluate<Placed>(`(() => {
		const nav = document.querySelector('nav[aria-label="Work Hub views"]');
		const content = nav.nextElementSibling.getBoundingClientRect();
		const { left, right, bottom, width } = nav.getBoundingClientRect();
		const rem = width / parseFloat(getComputedStyle(document.documentElement).fontSize);
		return {
			nav: { left, right, bottom, rem },
			content: { left: content.left, top: content.top },
			direction: getComputedStyle(nav).flexDirection,
			cut: nav.scrollWidth > nav.clientWidth,
		};
	})()`);

/** The navigation is a column 14rem wide at the page's left, with the view beside it. */
async function assertSideNavigation(started: OpenedPage, where: string): Promise<void> {
	const { nav, content, direction, cut } = await placed(started);
	assert.deepEqual(
		{ direction, left: nav.left, rem: nav.rem, cut },
		{ direction: "column", left: 0, rem: 14, cut: false },
		where,
	);
	assert.ok(content.left >= nav.right && content.top < nav.bottom, `${where}: the view is beside the navigation`);
}

/** The navigation is a row across the page's top, with the view under it. */
async function assertTopNavigation(started: OpenedPage, where: string): Promise<void> {
	const { nav, content, direction } = await placed(started);
	assert.deepEqual(
		{ direction, left: nav.left, contentLeft: content.left },
		{ direction: "row", left: 0, contentLeft: 0 },
		where,
	);
	assert.ok(content.top >= nav.bottom, `${where}: the view is under the navigation`);
}

async function look(started: OpenedPage, name: string): Promise<void> {
	await started.browser.screenshot(join(SHOTS, `work-hub-${name}.png`));
}

/** Neither the page nor the server reported anything. */
async function assertQuiet({ browser, server }: OpenedPage): Promise<void> {
	assert.deepEqual(await browser.leave(), []);
	assert.deepEqual(browser.errors, []);
	assert.deepEqual([server.errors, server.pageErrors], [[], []]);
}

const DIAGRAM = {
	title: "How a search runs",
	direction: "lr",
	nodes: [
		{ id: "reader", label: "Reader", subtitle: "Types a query", kind: "actor" },
		{ id: "search", label: "Search API", subtitle: "Ranks the hits", kind: "service" },
		{ id: "index", label: "Index", subtitle: "Rebuilt each night", kind: "store" },
		{ id: "log", label: "Query log", subtitle: "Kept for a week", kind: "artifact" },
	],
	edges: [
		{ id: "ask", from: "reader", to: "search", label: "asks" },
		{ id: "read", from: "search", to: "index", label: "reads" },
		{ id: "write", from: "search", to: "log", label: "" },
	],
} as const;

/** Draws the project's diagram and brings its run before the gate, as a session's agent would have. */
async function atTheGate(hub: Hub, projectId: ProjectId, mustFixCount: number): Promise<void> {
	await hub.setDiagram(
		{ projectId, diagram: { ...DIAGRAM, nodes: [...DIAGRAM.nodes], edges: [...DIAGRAM.edges] } },
		context,
	);
	const run = hub.snapshot.value.devflows.find((candidate) => candidate.projectId === projectId);
	assert.ok(run, "the handoff made a run");
	const checks = { testsPassed: 18, testsTotal: 20, mustFixCount };
	await hub.updateDevflow({ runId: run.runId, gateStatus: "awaiting_approval", ...checks }, context);
}

it("T043 an owner goes from notes to an approved gate on a desktop", { skip: BROWSER_SKIP }, async () => {
	const started = await opened(DESKTOP);
	const { browser } = started;
	const hub = await hubOf(started);
	await browser.click(ENTRY);
	await press(started, "Brief intake");
	await assertSideNavigation(started, "handoff");
	await browser.type("input[required]", "Search revamp");
	await browser.type('textarea[rows="12"]', NOTES);
	await browser.click('main [role="switch"]');
	await look(started, "desktop-handoff");
	await press(started, "Create project");
	await shows(started, "Answers in 200 ms");
	await look(started, "desktop-knowledge");
	await press(started, "Decisions");
	await shows(started, "Use an index");
	await look(started, "desktop-adr");

	const projectId = hub.snapshot.value.projects[0]?.projectId;
	assert.ok(projectId, "the handoff made a project");
	await atTheGate(hub, projectId, 1);
	await press(started, "Diagram");
	await browser.wait(`document.querySelectorAll("[data-hub-node]").length === 4`);
	await look(started, "desktop-diagram");

	await press(started, "Board & timeline");
	await press(started, "Move Build the index to In progress");
	await browser.wait(`document.querySelector('[data-hub-column="in_progress"] [data-hub-task]')`);
	await assertSideNavigation(started, "board");
	await assertFits(started, "board");
	await look(started, "desktop-board");
	const first = hub.snapshot.value.tasks.find(({ title }) => title === "Build the index");
	assert.equal(first?.column, "in_progress");
	if (first !== undefined)
		await hub.updateTask({ taskId: first.taskId, startDate: "2026-12-01", dueDate: "2026-12-10" }, context);
	await press(started, "Timeline");
	await browser.wait(`document.querySelector('[data-hub-timeline="bars"]')`);
	await look(started, "desktop-timeline");

	await press(started, "Approval gates");
	await shows(started, "1 must-fix finding is left.");
	await look(started, "desktop-gate");
	await browser.click('[role="checkbox"]');
	await press(started, "Approve");
	await browser.wait(`document.querySelector("[data-hub-approvals]") === null`);
	assert.equal(hub.snapshot.value.devflows[0]?.decisions[0]?.overrideMustFix, true);
	await press(started, "Overview");
	await assertFits(started, "overview");
	await look(started, "desktop-overview");

	await hub.createProject({ title: TITLE }, context);
	await press(started, "Projects");
	await press(started, TITLE);
	await shows(started, "Background");
	await assertSideNavigation(started, "a project of a long title");
	await assertFits(started, "a project of a long title");
	await look(started, "desktop-long-title");
	await assertQuiet(started);
});

it("T044 every view fits a phone, and works there", { skip: BROWSER_SKIP }, async () => {
	const started = await opened(PHONE);
	const { browser } = started;
	const hub = await hubOf(started);
	const { projectId } = await hub.intakeHandoff(
		{
			title: TITLE,
			summary: "Faster search",
			background: "",
			specs: [{ title: "Answers in 200 ms", detail: "a-long-unbroken-word-".repeat(6) }],
			adrs: [{ title: "Use an index", decision: "Scans are slow" }],
			tasks: [
				{ title: "Build the index", done: false },
				{ title: "Move the readers", done: true },
			],
			priority: "high",
			dueDate: "2026-12-10",
			sessionId: null,
			devflow: { branch: "devflow/a-rather-long-branch-name-for-the-search-index" },
		},
		context,
	);
	await atTheGate(hub, projectId, 0);
	await browser.click(ENTRY);
	const views = [
		["Overview", "Needs attention"],
		["Projects", "New project"],
		["Brief intake", "Preview"],
		["Board & timeline", "In progress (0)"],
	] as const;
	for (const [name, words] of views) {
		await press(started, name);
		await shows(started, words);
		await assertTopNavigation(started, name);
		await assertFits(started, name);
		await look(started, `phone-${name.toLowerCase().replaceAll(/[^a-z]+/g, "-")}`);
	}
	await press(started, "Backlog (1)");
	await shows(started, "Build the index");
	assert.equal(await browser.evaluate(`document.querySelectorAll("[data-hub-column]").length`), 1);
	await assertFits(started, "one column");
	await look(started, "phone-column");
	await press(started, "Timeline");
	await browser.wait(`document.querySelector('[data-hub-timeline="agenda"]')`);
	await assertFits(started, "agenda");
	await look(started, "phone-agenda");

	await press(started, "Projects");
	await press(started, TITLE);
	for (const [tab, words] of [
		["Knowledge", "Answers in 200 ms"],
		["Decisions", "Use an index"],
		["Diagram", "Add node"],
		["Tasks", "New task"],
		["Pipelines", "Your decision on"],
	] as const) {
		await press(started, tab);
		await shows(started, words);
		await assertFits(started, tab);
		await look(started, `phone-project-${tab.toLowerCase().replaceAll(" ", "-")}`);
	}
	await press(started, "Approve");
	await browser.wait(`document.querySelector("[data-hub-approvals]") === null`);
	assert.equal(hub.snapshot.value.devflows[0]?.decisions.length, 1);
	await assertQuiet(started);
});

it("T045 shows a run that came to its gate after the connection was cut", { skip: BROWSER_SKIP }, async () => {
	const started = await opened(DESKTOP);
	const { browser } = started;
	const hub = await hubOf(started);
	await browser.click(ENTRY);
	await press(started, "Approval gates");
	await shows(started, "No pipeline runs yet.");
	const before = await browser.evaluate<number>("testSockets.length");
	await browser.evaluate("testSockets.forEach((socket) => socket.close())");
	const { projectId } = await hub.createProject({ title: "Search revamp" }, context);
	const { runId } = await hub.createDevflow({ projectId, title: "Index rebuild" }, context);
	await hub.updateDevflow({ runId, gateStatus: "awaiting_approval" }, context);
	await browser.wait(`testSockets.length > ${before} && testSockets.at(-1).readyState === WebSocket.OPEN`);
	await browser.wait(`document.querySelector('[data-hub-approvals="1"]')`);
	await browser.wait(`document.querySelector('[data-hub-run="${runId}"]')`);
	await assertQuiet(started);
});
