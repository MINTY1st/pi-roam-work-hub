// In Chromium, the hub's four roots, including the ones Pi opens outside the app.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, type OpenedPage } from "@earendil-works/pi-roam/v1/testing";
import {
	appearance,
	assertApart,
	assertDrawerFits,
	assertFits,
	assertQuiet,
	assertSideNavigation,
	closed,
	ENTRY,
	hubOf,
	opened,
	press,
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
