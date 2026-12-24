// The hub beside a session's chat and its gates in Pi Roam's own inbox, in Chromium on a real server: what they look
// like at both widths, and that a gate decided in one place is over in every other.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sleep, until } from "@earendil-works/pi-roam/v1";
import {
	BROWSER_SKIP,
	DESKTOP,
	type OpenedPage,
	PHONE,
	type Viewport,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { DevflowRunId, OperationId } from "../src/contract.ts";
import type { ExecutionState, TaskColumn } from "../src/own.ts";
import {
	assertApart,
	assertDrawerFits,
	assertFits,
	assertQuiet,
	closed,
	hubOf,
	look,
	opened,
	openSession,
	press,
	providerCalls,
	sessionOn,
	shows,
} from "./browser-kit.ts";

afterEach(closed);

const PANE = "[data-hub-side-pane]";
const GATE = "[data-hub-gate-request]";
const PROJECT = "Search revamp for everyone who waits too long for their answers";
const TASK = "Build the index";
const OTHER_TASK = "Send the bill";

const present = ({ browser }: OpenedPage, selector: string) =>
	browser.wait(`document.querySelector(${JSON.stringify(selector)})?.checkVisibility() === true`);
const gone = ({ browser }: OpenedPage, selector: string) =>
	browser.wait(`document.querySelector(${JSON.stringify(selector)}) === null`);

/** Presses the control of that name inside `place`: the page behind it may have one of the same name. */
async function pressIn({ browser }: OpenedPage, place: string, name: string): Promise<void> {
	await browser.wait(`(() => {
		document.querySelector("[data-test-press]")?.removeAttribute("data-test-press");
		const found = [...document.querySelectorAll(${JSON.stringify(place)} + " :is(button, a, [role=menuitem])")]
			.find((one) => {
				const name = one.ariaLabel ?? one.textContent.trim();
				return one.checkVisibility() && [name, name.replace(/\\s*\\d+$/, "")].includes(${JSON.stringify(name)});
			});
		found?.setAttribute("data-test-press", "");
		return found !== undefined && !found.disabled;
	})()`);
	await browser.click("[data-test-press]");
}

/** Opens the hub beside the chat from the "+" menu, a menu on a desktop and a sheet on a phone. */
async function openBeside(started: OpenedPage): Promise<void> {
	await started.browser.click('[aria-label="Add a view"]');
	await pressIn(started, ':is([role="menu"], [role="dialog"])', "Work Hub");
	await present(started, PANE);
	await started.browser.settled(PANE);
}

/** Nothing in `selector` is wider than it, and it lies inside the page. */
async function assertInside({ browser }: OpenedPage, selector: string, where: string): Promise<void> {
	const placed = await browser.evaluate<object>(`(() => {
		const one = document.querySelector(${JSON.stringify(selector)});
		const { left, right } = one.getBoundingClientRect();
		const wide = [...one.querySelectorAll("*")].filter((part) =>
			part.checkVisibility() && part.getBoundingClientRect().right > right + 1);
		return {
			inside: left >= -1 && right <= innerWidth + 1,
			fits: one.scrollWidth <= one.clientWidth + 1,
			wide: wide.map((part) => part.tagName + " " + part.textContent.slice(0, 40)),
		};
	})()`);
	assert.deepEqual(placed, { inside: true, fits: true, wide: [] }, where);
}

/** A session with a task of its own, and a task of another project. */
async function beside(viewport: Viewport, options: { readonly withProvider?: boolean } = {}) {
	const started = await opened(viewport, { ...options, isQuick: options.withProvider === true });
	const hub = await hubOf(started);
	const session = await sessionOn(started, "Index session");
	const { projectId } = await hub.createProject({ title: PROJECT }, context);
	const { projectId: other } = await hub.createProject({ title: "Billing" }, context);
	const { taskId } = await hub.createTask({ projectId, title: TASK, sessionId: session }, context);
	await hub.createTask({ projectId: other, title: OTHER_TASK }, context);
	return { started, browser: started.browser, hub, session, projectId, taskId };
}
type Beside = Awaited<ReturnType<typeof beside>>;

const startRun = ({ hub, taskId }: Beside) =>
	hub.startManagedRun({ taskId, goal: "Up to the PR", operationId: "operation-1" as OperationId }, context);

/** Waits until the hub has the run in that state and its task in that column. */
async function reached({ hub, taskId }: Beside, state: ExecutionState, column: TaskColumn): Promise<void> {
	await until(
		hub.snapshot,
		({ devflows, tasks }) =>
			devflows[0]?.executionState === state && tasks.some((one) => one.taskId === taskId && one.column === column),
		within(`${state} in ${column}`, context),
	);
}

/** Waits until Pi Roam's own count of requests is that, on the sidebar's Inbox. */
async function waiting({ browser }: OpenedPage, count: number): Promise<void> {
	const name = `Inbox, ${count} request${count === 1 ? "" : "s"} waiting`;
	await browser.wait(`document.querySelector('[aria-label=${JSON.stringify(name)}]')`);
}

const openInbox = (started: OpenedPage) => started.open("/-/~inbox?app=pi.coding.app");

/** One decision, sent to the provider once, however many places could have decided it. */
async function assertDecidedOnce({ hub }: Beside, runId: DevflowRunId, wanted: readonly string[]): Promise<void> {
	// Long enough for a second one to come, at the pace of the copy.
	await sleep(400, context);
	const run = hub.snapshot.value.devflows.find((one) => one.runId === runId);
	assert.equal(run?.decisions.length, wanted.includes("approveDesign") ? 1 : 0);
	assert.deepEqual(await providerCalls(), wanted);
}

it("T152 the hub opens beside the chat on a desktop, and works there", { skip: BROWSER_SKIP }, async () => {
	const { started, browser, hub, session, projectId, taskId } = await beside(DESKTOP);
	const { runId } = await hub.createDevflow({ projectId, title: "Rollout", preset: "standard" }, context);
	await hub.updateDevflow({ runId, stageSummary: "Step by step", gateStatus: "awaiting_approval" }, context);
	await openSession(started, session);
	await openBeside(started);
	await present(started, '[aria-label="Send"]');
	await pressIn(started, PANE, "Backlog (1)");
	await present(started, `${PANE} [data-hub-task]`);
	assert.equal((await browser.text(PANE)).includes(OTHER_TASK), false, "the session's own tasks come first");
	await assertInside(started, PANE, "board");
	await look(started, "side-desktop-board");
	await pressIn(started, PANE, "All");
	await pressIn(started, PANE, OTHER_TASK);
	await assertDrawerFits(started, "task");
	await press(started, "Close");
	await gone(started, "[data-hub-drawer]");
	await assertApart(started, `${PANE} [data-hub-task]`);
	await pressIn(started, PANE, `Move ${TASK} to In progress`);
	await until(
		hub.snapshot,
		({ tasks }) => tasks.some((one) => one.taskId === taskId && one.column === "in_progress"),
		within("the move", context),
	);
	await pressIn(started, PANE, "Projects");
	await shows(started, "Billing");
	await assertInside(started, PANE, "projects");
	await look(started, "side-desktop-projects");
	await pressIn(started, PANE, "Approvals");
	await assertInside(started, PANE, "approvals");
	await look(started, "side-desktop-approvals");
	await pressIn(started, PANE, "Approve & continue");
	await until(hub.snapshot, ({ devflows }) => devflows[0]?.decisions.length === 1, within("the decision", context));
	await assertFits(started, "session");
	await pressIn(started, PANE, "Open full Work Hub");
	await present(started, 'nav[aria-label="Work Hub views"]');
	await assertQuiet(started);
});

it(
	"T153 a managed run's gate is approved in Pi Roam's inbox, and its task follows the run",
	{ skip: BROWSER_SKIP },
	async () => {
		const given = await beside(DESKTOP, { withProvider: true });
		const { started, browser, hub, taskId } = given;
		const column = () => hub.snapshot.value.tasks.find((one) => one.taskId === taskId)?.column;
		assert.equal(column(), "backlog");
		const { runId } = await startRun(given);
		await reached(given, "awaiting_approval", "in_progress");
		await openInbox(started);
		await waiting(started, 1);
		await browser.click("[data-coding-inbox-row]");
		await present(started, GATE);
		await shows(started, "An index per language");
		await assertInside(started, GATE, "gate");
		await look(started, "inbox-desktop-gate");
		await pressIn(started, GATE, "Open in Work Hub");
		await present(started, `[data-hub-run="${runId}"]`);
		await openInbox(started);
		await browser.click("[data-coding-inbox-row]");
		await pressIn(started, GATE, "Approve & continue");
		await gone(started, '[data-hub-gate-request="open"]');
		await waiting(started, 0);
		await reached(given, "completed", "review");
		await assertDecidedOnce(given, runId, ["start", "approveDesign"]);
		await openInbox(started);
		await pressHistory(started);
		await shows(started, "Approved Plan");
		await look(started, "inbox-desktop-history");
		await assertQuiet(started);
	},
);

/** Opens the inbox's history, and the one request in it. */
async function pressHistory({ browser }: OpenedPage): Promise<void> {
	await browser.wait(`(() => {
		const tab = [...document.querySelectorAll('[role="tab"]')].find((one) => one.textContent.trim() === "History");
		tab?.setAttribute("data-test-history", "");
		return tab !== undefined;
	})()`);
	await browser.click("[data-test-history]");
	await browser.wait(`document.querySelector('[data-test-history][aria-selected="true"]')`);
	// Pi Roam's list drops a press that comes right after its tab changed: press again, as a person would.
	for (let tries = 0; tries < 5; tries++) {
		await browser.click("[data-coding-inbox-row]");
		await sleep(300, context);
		if (await browser.evaluate<boolean>(`document.querySelector(${JSON.stringify(GATE)}) !== null`)) return;
	}
	assert.fail("the request in the history never opened");
}

for (const [where, decide, calls, reason] of [
	["approved in the hub", "Approve & continue", ["start", "approveDesign"], "decided there"],
	["stopped in the hub", "Stop", ["start", "stop"], "the run was stopped"],
	["approved beside the chat", "Approve & continue", ["start", "approveDesign"], "decided there"],
	["stopped beside the chat", "Stop", ["start", "stop"], "the run was stopped"],
] as const)
	it(`T154 a gate ${where} is over in Pi Roam's inbox`, { skip: BROWSER_SKIP }, async () => {
		const given = await beside(DESKTOP, { withProvider: true });
		const { started, hub, session } = given;
		const { runId } = await startRun(given);
		await reached(given, "awaiting_approval", "in_progress");
		await openSession(started, session);
		await waiting(started, 1);
		const isBeside = where.endsWith("chat");
		if (isBeside) {
			await openBeside(started);
			await pressIn(started, PANE, "Approvals");
		} else await started.open(`/-/devflow/${runId}?app=minty.work-hub.app`);
		await pressIn(started, `[data-hub-run="${runId}"]`, decide);
		if (decide === "Stop") await pressIn(started, ':is([role="dialog"], [role="alertdialog"])', "Stop");
		await until(hub.closingInboxRequests, (rows) => rows.length === 0, within("the request's end", context));
		await assertDecidedOnce(given, runId, calls);
		if (isBeside) await waiting(started, 0);
		await openInbox(started);
		await waiting(started, 0);
		await gone(started, "[data-coding-inbox-row]");
		await pressHistory(started);
		await shows(started, `Closed by Work Hub: ${reason}`);
		await assertQuiet(started);
	});

it("T155 on a phone the hub beside the chat and the inbox's gate fit", { skip: BROWSER_SKIP }, async () => {
	const given = await beside(PHONE, { withProvider: true });
	const { started, browser, session } = given;
	await startRun(given);
	await reached(given, "awaiting_approval", "in_progress");
	await openSession(started, session);
	await openBeside(started);
	for (const tab of ["Board", "Projects", "Approvals"]) {
		await pressIn(started, PANE, tab);
		await assertInside(started, PANE, tab);
		await assertFits(started, tab);
		await assertApart(started, `${PANE} button`);
		await look(started, `side-phone-${tab.toLowerCase()}`);
	}
	await pressIn(started, PANE, "Board");
	await pressIn(started, PANE, TASK);
	await assertDrawerFits(started, "task");
	await press(started, "Close");
	await gone(started, "[data-hub-drawer]");
	await openInbox(started);
	await browser.click("[data-coding-inbox-row]");
	await present(started, GATE);
	await browser.settled(GATE);
	await assertInside(started, GATE, "gate");
	await assertFits(started, "inbox");
	await assertApart(started, `${GATE} :is(button, a, textarea)`);
	await look(started, "inbox-phone-gate");
	await pressIn(started, GATE, "Approve & continue");
	await reached(given, "completed", "review");
	await gone(started, '[data-hub-gate-request="open"]');
	await assertQuiet(started);
});
