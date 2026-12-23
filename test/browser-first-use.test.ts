// What a new owner sees in Chromium: the sample at one click up to its approved gate, and a brief with each preset at
// both widths. Runs with `npm run test:browser`; its screenshots go to `PI_ROAM_SHOTS`.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { assertFits, assertQuiet, closed, ENTRY, hubOf, look, opened, press, shows } from "./browser-kit.ts";

afterEach(closed);

const counts = ({ browser }: OpenedPage, selector: string, count: number) =>
	browser.wait(`document.querySelectorAll(${JSON.stringify(selector)}).length === ${count}`);

/** The view shows `words`, fits the page, and is kept in a screenshot. */
async function seen(started: OpenedPage, name: string, words: string): Promise<void> {
	await shows(started, words);
	await assertFits(started, name);
	await look(started, name);
}

it("T067 one click fills an empty hub, up to the sample's approved gate", { skip: BROWSER_SKIP }, async () => {
	const started = await opened(DESKTOP);
	const { browser } = started;
	const hub = await hubOf(started);
	await browser.click(ENTRY);
	await seen(started, "sample-empty", "Welcome to Work Hub");
	await press(started, "Load sample project");
	await seen(started, "sample-overview", "Incremental FTS5 indexer");
	assert.equal(await browser.evaluate(`document.body.innerText.includes("Welcome to Work Hub")`), false);

	await press(started, "Projects");
	await press(started, "Offline Search Index");
	await seen(started, "sample-knowledge", "Query latency under 100 ms");
	await press(started, "Decisions");
	await seen(started, "sample-decisions", "Use SQLite FTS5 for the index");
	await press(started, "Diagram");
	await counts(started, "svg [data-hub-node]", 5);
	await seen(started, "sample-diagram", "How a query is answered");

	await press(started, "Board & timeline");
	for (const column of ["backlog", "in_progress", "review", "done"])
		await counts(started, `[data-hub-column="${column}"] [data-hub-task]`, 1);
	await seen(started, "sample-board", "Index notes as they change");
	await press(started, "Timeline");
	await counts(started, '[data-hub-timeline="bars"]', 1);
	await seen(started, "sample-timeline", "Define the index schema");

	await press(started, "Approval gates");
	await counts(started, '[data-hub-preset="standard"]', 1);
	await counts(started, 'ol[aria-label="Stages of Incremental FTS5 indexer"] > li', 5);
	await seen(started, "sample-gates", "Your decision on");
	await press(started, "Approve");
	await browser.wait(`document.querySelector("[data-hub-approvals]") === null`);
	const [run] = hub.snapshot.value.devflows;
	assert.deepEqual([run?.decisions.length, run?.currentStage, run?.gateStatus], [2, "pr", "approved"]);
	await assertFits(started, "after the approval");
	await assertQuiet(started);
});

const PRESETS = [
	["Simple (3 stages)", "simple", 3],
	["Standard (5 stages)", "standard", 5],
	["Two-stage review (6 stages)", "two_stage", 6],
] as const;

/** Fills in a brief, picks the preset its run takes, and creates the project. */
async function takeIn(started: OpenedPage, title: string, presetName: string): Promise<void> {
	const { browser } = started;
	await press(started, "Brief intake");
	await browser.type("input[required]", title);
	await browser.type(
		'textarea[rows="12"]',
		"## Specs\n- Fast\n## Decisions\n- Use an index\n## Tasks\n- [ ] Build it",
	);
	await browser.click('main [role="switch"]');
	if (presetName !== "Standard (5 stages)") {
		await press(started, "Pipeline preset");
		await press(started, presetName);
	}
	await browser.wait(`document.querySelector('[role="combobox"][aria-label="Pipeline preset"]')
		?.textContent.trim() === ${JSON.stringify(presetName)}`);
}

for (const [width, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	it(`T068 a brief of each preset works in every view on a ${width}`, { skip: BROWSER_SKIP }, async () => {
		const started = await opened(viewport);
		await started.browser.click(ENTRY);
		for (const [presetName, preset, stages] of PRESETS) {
			const title = `A ${preset} brief`;
			await takeIn(started, title, presetName);
			await seen(started, `${width}-${preset}-intake`, "Create a pipeline run too");
			await press(started, "Create project");
			await shows(started, "Fast");
			for (const [tab, words] of [
				["Knowledge", "Fast"],
				["Decisions", "Use an index"],
				["Diagram", "Add node"],
				["Tasks", "New task"],
				["Pipelines", presetName],
			] as const) {
				await press(started, tab);
				await seen(started, `${width}-${preset}-${tab.toLowerCase()}`, words);
			}
			await counts(started, `ol[aria-label="Stages of ${title}"] > li`, stages);
		}
		await press(started, "Approval gates");
		await counts(started, "[data-hub-preset]", PRESETS.length);
		await seen(started, `${width}-gates`, "Two-stage review (6 stages)");
		await assertQuiet(started);
	});
}
