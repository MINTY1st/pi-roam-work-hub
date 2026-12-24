// An owner's whole way through the hub in Chromium at both widths, and that it goes on after the page's connection was
// cut. Runs with `npm run test:browser`; its screenshots go to `PI_ROAM_SHOTS`.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { ProjectId } from "../src/contract.ts";
import {
	assertFits,
	assertQuiet,
	assertSideNavigation,
	assertTopNavigation,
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
const NOTES = [
	"## Specs",
	"- Answers in 200 ms",
	"## Decisions",
	"- Use an index: scans are slow",
	"## Tasks",
	"- [ ] Build the index",
	"- [ ] Move the readers",
].join("\n");

/** Brings the project's run before the gate, as a session's agent would have. */
async function atTheGate(hub: Hub, projectId: ProjectId, mustFixCount: number): Promise<void> {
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
	await browser.settled('[data-hub-drawer="handoff"]');
	await browser.type("input[required]", "Search revamp");
	await browser.type('textarea[rows="12"]', NOTES);
	await browser.click('[data-hub-drawer="handoff"] [role="switch"]');
	await look(started, "desktop-handoff");
	await press(started, "Create project");
	await shows(started, "Answers in 200 ms");
	await look(started, "desktop-knowledge");
	await press(started, "Decision log");
	await shows(started, "Use an index");
	await look(started, "desktop-adr");

	const projectId = hub.snapshot.value.projects[0]?.projectId;
	assert.ok(projectId, "the handoff made a project");
	await atTheGate(hub, projectId, 1);
	await press(started, "Board");
	await press(started, "Move Build the index to In progress");
	await browser.wait(`document.querySelector('[data-hub-column="in_progress"] [data-hub-task]')`);
	await assertSideNavigation(started, "board");
	await assertFits(started, "board");
	await look(started, "desktop-board");
	const first = hub.snapshot.value.tasks.find(({ title }) => title === "Build the index");
	assert.equal(first?.column, "in_progress");

	await press(started, "Approvals");
	await shows(started, "1 must-fix finding is left.");
	await look(started, "desktop-gate");
	await browser.click('[role="checkbox"]');
	await press(started, "Approve & continue");
	await browser.wait(`document.querySelector("[data-hub-approvals]") === null`);
	assert.equal(hub.snapshot.value.devflows[0]?.decisions[0]?.overrideMustFix, true);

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
		["Approvals", "Needs attention"],
		["Projects", "New project"],
		["Board", "In progress (0)"],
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

	await press(started, "Projects");
	await press(started, TITLE);
	for (const [tab, words] of [
		["Settled specs", "Answers in 200 ms"],
		["Decision log", "Use an index"],
		["Tasks", "New task"],
		["Pipelines", "Your decision on"],
	] as const) {
		await press(started, tab);
		await shows(started, words);
		await assertFits(started, tab);
		await look(started, `phone-project-${tab.toLowerCase().replaceAll(" ", "-")}`);
	}
	await press(started, "Approve & continue");
	await browser.wait(`document.querySelector("[data-hub-approvals]") === null`);
	assert.equal(hub.snapshot.value.devflows[0]?.decisions.length, 1);
	await assertQuiet(started);
});

for (const viewport of [DESKTOP, PHONE]) {
	const where = viewport === PHONE ? "a phone" : "a desktop";
	it(`T089 a long plan keeps its lines and scrolls inside its stage on ${where}`, { skip: BROWSER_SKIP }, async () => {
		const started = await opened(viewport);
		const { browser } = started;
		const hub = await hubOf(started);
		const brief = { title: TITLE, specs: [], adrs: [], tasks: [{ title: "Index" }], briefId: "x".repeat(64) };
		const { projectId, runId } = await hub.intakeHandoff({ ...brief, devflow: { branch: "" } }, context);
		assert.ok(runId !== null);
		const plan = `${"unbroken-".repeat(20)}\n${"Step\n".repeat(300)}`;
		await hub.updateDevflow({ runId, stageSummary: plan }, context);
		await browser.click(ENTRY);
		await press(started, "Projects");
		await press(started, TITLE);
		await browser.wait(`document.querySelector("[data-hub-brief-id]")`);
		await assertFits(started, "a brief's ID");
		await press(started, "Pipelines");
		await browser.wait(`document.querySelector("[data-hub-step-summary]")`);
		const box = await browser.evaluate<Record<string, boolean>>(`(() => {
			const one = document.querySelector("[data-hub-step-summary]");
			const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
			const lines = one.innerText.split("\\n").length;
			one.scrollTop = 50;
			return { keepsLines: lines > 300, isLow: one.clientHeight > 0 && one.clientHeight <= 24 * rem + 1,
				scrolls: one.scrollTop === 50, isNarrow: one.scrollWidth <= one.clientWidth + 1 };
		})()`);
		assert.deepEqual(box, { keepsLines: true, isLow: true, scrolls: true, isNarrow: true });
		await assertFits(started, "a long plan");
		await look(started, `${viewport === PHONE ? "phone" : "desktop"}-long-plan`);
		assert.equal(hub.snapshot.value.projects[0]?.projectId, projectId);
		await assertQuiet(started);
	});
}

for (const viewport of [DESKTOP, PHONE]) {
	const where = viewport === PHONE ? "phone" : "desktop";
	it(`T094 one press leads from any view to the chat on a ${where}`, { skip: BROWSER_SKIP }, async () => {
		const started = await opened(viewport);
		const { browser } = started;
		await browser.click(ENTRY);
		for (const [name, words] of [
			["Board", "Welcome"],
			["Projects", "New project"],
			["Approvals", "No pipeline runs yet."],
		] as const) {
			await press(started, name);
			await shows(started, words);
			const inReach = await browser.evaluate(`(() => {
				const link = [...document.querySelectorAll("nav a")].find((one) => one.textContent.trim() === "Back to chat");
				const { left, right, top, bottom } = link.getBoundingClientRect();
				const drawn = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
				return left >= 0 && right <= innerWidth && link.contains(drawn);
			})()`);
			assert.equal(inReach, true, name);
			await assertFits(started, name);
			await look(started, `${where}-back-to-chat-${name.toLowerCase().replaceAll(" ", "-")}`);
		}
		await press(started, "Back to chat");
		await browser.wait(`location.search === "?app=pi.coding.app"`);
		await browser.wait(`document.querySelector('nav[aria-label="Work Hub views"]') === null`);
		await look(started, `${where}-back-in-chat`);
		await assertQuiet(started);
	});
}

it("T045 shows a run that came to its gate after the connection was cut", { skip: BROWSER_SKIP }, async () => {
	const started = await opened(DESKTOP);
	const { browser } = started;
	const hub = await hubOf(started);
	await browser.click(ENTRY);
	await press(started, "Approvals");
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
