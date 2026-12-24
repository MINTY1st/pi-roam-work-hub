// Pipelines that a provider executes, in Chromium on a real server: made ready and stopped from a task's drawer, taken
// from the board to the approval inbox, and all of it on a phone. Runs with `npm run test:browser`.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, PHONE, within } from "@earendil-works/pi-roam/v1/testing";
import type { DevflowRun } from "../src/own.ts";
import {
	assertApart,
	assertDrawerFits,
	assertFits,
	assertQuiet,
	closed,
	ENTRY,
	type Hub,
	hubOf,
	look,
	opened,
	press,
	shows,
} from "./browser-kit.ts";

afterEach(closed);

const TITLE = "Search revamp for everyone who waits too long for their answers";
const TASK = "Build the index";
const GOAL = "The index answers every search, up to a pull request";
const PANEL = '[data-hub-drawer="task"] [data-hub-execution]';
const gone = ({ browser }: OpenedPage, selector: string) =>
	browser.wait(`document.querySelector(${JSON.stringify(selector)}) === null`);
const present = ({ browser }: OpenedPage, selector: string) =>
	browser.wait(`document.querySelector(${JSON.stringify(selector)})`);

/** Waits until the hub's only run is as `isDone` says. */
async function runIs(hub: Hub, isDone: (run: DevflowRun) => boolean): Promise<void> {
	// A provider is asked again every 15 seconds.
	const soon = withAbortSignal(AbortSignal.timeout(40_000), within("the run", context));
	await until(hub.snapshot, ({ devflows: [run] }) => run !== undefined && isDone(run), soon);
}

/** Makes a project through the intake drawer of the view shown. */
async function takeIn(started: OpenedPage, name: string): Promise<void> {
	const { browser } = started;
	await press(started, "Brief intake");
	await assertDrawerFits(started, "handoff");
	await browser.type('[data-hub-drawer="handoff"] input[required]', TITLE);
	await browser.type('[data-hub-drawer="handoff"] textarea[rows="12"]', `## Tasks\n- [ ] ${TASK}`);
	await assertDrawerFits(started, "handoff");
	await look(started, `managed-${name}-intake`);
	await press(started, "Create project");
	await gone(started, "[data-hub-drawer]");
}

/** Opens the task's drawer and makes it ready, its goal confirmed. */
async function makeReady(started: OpenedPage, name: string): Promise<void> {
	const { browser } = started;
	await press(started, TASK);
	await press(started, "Start pipeline (Mark Ready)");
	await browser.type(`${PANEL} textarea[required]`, GOAL);
	await assertDrawerFits(started, "task");
	await assertApart(started, `${PANEL} :is(input, textarea, button)`);
	await browser.evaluate(`document.querySelector('${PANEL} form').scrollIntoView({ block: "end" })`);
	await look(started, `managed-${name}-start`);
	await press(started, "Confirm & mark Ready");
	await gone(started, `${PANEL} form`);
}

/** Stops the waiting run from the drawer, once the question is answered. */
async function stop(started: OpenedPage, name: string): Promise<void> {
	const { browser } = started;
	await browser.wait(`document.querySelector('${PANEL}').innerText.includes("No execution provider is connected")`);
	await present(started, `${PANEL} [data-hub-execution-state="awaiting_provider"]`);
	await assertDrawerFits(started, "task");
	await assertApart(started, `${PANEL} :is(a, button, p, [role=note])`);
	await browser.evaluate(`document.querySelector('${PANEL}').scrollIntoView({ block: "end" })`);
	await look(started, `managed-${name}-waiting`);
	await press(started, "Stop");
	await shows(started, "Already pushed commits are not undone");
	await assertFits(started, "the question before a stop");
	await look(started, `managed-${name}-stop`);
	await browser.click('[role="dialog"]:not([data-hub-drawer]) button:last-of-type');
	await present(started, `${PANEL} [data-hub-execution-state="stopped"]`);
	await browser.escape();
	await gone(started, "[data-hub-drawer]");
}

it("T135 a desktop takes a brief in, makes its task ready and stops it", { skip: BROWSER_SKIP }, async () => {
	const started = await opened(DESKTOP);
	const { browser } = started;
	const hub = await hubOf(started);
	await browser.click(ENTRY);
	await shows(started, "Welcome to Work Hub");
	await takeIn(started, "desktop");
	const projectId = hub.snapshot.value.projects[0]?.projectId;
	await press(started, "Board");
	await present(started, `[data-hub-swimlane="${projectId}"] [data-hub-task]`);
	await press(started, `Move ${TASK} to In progress`);
	await press(started, `Move ${TASK} to Backlog`);
	await present(started, '[data-hub-column="backlog"] [data-hub-task]');
	assert.equal(hub.snapshot.value.devflows.length, 0, "a move starts nothing");
	await makeReady(started, "desktop");
	await stop(started, "desktop");
	const [run] = hub.snapshot.value.devflows;
	assert.deepEqual([run?.executionState, run?.approvedGoal, run?.managed], ["stopped", GOAL, true]);
	await assertFits(started, "the board after a stop");
	await look(started, "managed-desktop-board");
	await assertQuiet(started);
});

it("T136 the board leads to a gate, whose approval its provider completes", { skip: BROWSER_SKIP }, async () => {
	const started = await opened(DESKTOP, { withProvider: true });
	const { browser } = started;
	const hub = await hubOf(started);
	await browser.click(ENTRY);
	await takeIn(started, "provider");
	await press(started, "Board");
	await makeReady(started, "provider");
	await runIs(hub, ({ executionState }) => executionState === "awaiting_approval");
	await browser.wait(`document.querySelector('${PANEL}').innerText.includes("Approve & continue")`);
	await assertApart(started, `${PANEL} :is(a, button, textarea)`);
	await look(started, "managed-desktop-drawer-gate");
	await browser.escape();
	await gone(started, "[data-hub-drawer]");

	await shows(started, "1 approval waiting");
	await look(started, "managed-desktop-strip");
	await press(started, "Open approval inbox");
	const buttons = "[data-hub-run] [data-hub-stage-button]";
	await present(started, buttons);
	await assertApart(started, buttons);
	const tops = await browser.evaluate<number>(
		`new Set([...document.querySelectorAll("${buttons}")].map((one) => one.getBoundingClientRect().top)).size`,
	);
	assert.equal(tops, 1, "the stages stand in a row");
	assert.equal(await browser.evaluate(`document.querySelectorAll("[data-hub-stage-pane]").length`), 1);
	await shows(started, "An index per language");
	await assertFits(started, "the inbox");
	await look(started, "managed-desktop-inbox");
	await press(started, "Approve & continue");
	await runIs(hub, ({ executionState }) => executionState === "completed");
	const [decision] = hub.snapshot.value.devflows[0]?.decisions ?? [];
	assert.deepEqual([decision?.action, decision?.stage], ["approve", "plan"]);
	await gone(started, "[data-hub-approvals]");

	await press(started, "Projects");
	await press(started, TITLE);
	for (const [tab, words] of [
		["Settled specs", "New spec"],
		["Decision log", "New decision"],
		["Tasks", TASK],
		["Pipelines", "Completed & stopped (1)"],
	] as const) {
		await press(started, tab);
		await shows(started, words);
		await assertFits(started, tab);
	}
	await press(started, "Back to chat");
	await gone(started, 'nav[aria-label="Work Hub views"]');
	await assertQuiet(started);
});

it("T137 on a phone the three screens and both drawers fit, up to a stop", { skip: BROWSER_SKIP }, async () => {
	const started = await opened(PHONE);
	await started.browser.click(ENTRY);
	await takeIn(started, "phone");
	await press(started, "Board");
	await press(started, "Backlog (1)");
	await makeReady(started, "phone");
	await stop(started, "phone");
	for (const [name, card] of [
		["Board", "[data-hub-task]"],
		["Projects", "li[data-hub-project]"],
		["Approvals", "main button"],
	] as const) {
		await press(started, name);
		if (name === "Board") await press(started, "Backlog (1)");
		await present(started, card);
		await assertApart(started, card);
		await assertFits(started, name);
		await look(started, `managed-phone-${name.toLowerCase()}`);
	}
	await press(started, "Completed & stopped (1)");
	await present(started, '[data-hub-run] [data-hub-execution-state="stopped"]');
	await assertFits(started, "a stopped run");
	await assertApart(started, "[data-hub-run] :is(a, button)");
	await look(started, "managed-phone-stopped");
	await assertQuiet(started);
});
