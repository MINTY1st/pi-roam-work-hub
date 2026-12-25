import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, PHONE, within } from "@earendil-works/pi-roam/v1/testing";
import {
	appearance,
	assertApart,
	assertFits,
	assertQuiet,
	closed,
	ENTRY,
	type Hub,
	hubOf,
	opened,
	press,
	providerCalls,
	styleOf,
} from "./browser-kit.ts";

afterEach(closed);

const desktop = { ...DESKTOP, height: 800 };
const drawer = '[data-hub-drawer="task"]';
const column = (name: string) => `[data-hub-column="${name}"]`;
const card = (taskId: string) => `[data-hub-task="${taskId}"]`;
const title = (taskId: string) => `${card(taskId)} [data-hub-task-open]`;
const present = ({ browser }: OpenedPage, selector: string) =>
	browser.wait(`document.querySelector(${JSON.stringify(selector)})`);
const absent = ({ browser }: OpenedPage, selector: string) =>
	browser.wait(`!document.querySelector(${JSON.stringify(selector)})`);
const painted = ({ browser }: OpenedPage) =>
	browser.evaluate(`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))`);

async function sample(withProvider = false) {
	const started = await opened(desktop, { withProvider, isQuick: withProvider });
	const hub = await hubOf(started);
	const { projectId } = await hub.loadSampleProject({}, context);
	await started.browser.click(ENTRY);
	await present(started, `${column("backlog")} [data-hub-task]`);
	// The entry is in the title bar. Its focus belongs to a different Pi Roam command scope.
	await press(started, "By project");
	const tasks = hub.snapshot.value.tasks;
	const first = tasks.find((task) => task.column === "backlog");
	const second = tasks.find((task) => task.column === "in_progress");
	assert.ok(first && second);
	return { started, browser: started.browser, hub, first, second, projectId };
}

const keys = {
	j: ["KeyJ", 74],
	k: ["KeyK", 75],
	c: ["KeyC", 67],
	p: ["KeyP", 80],
	"[": ["BracketLeft", 219],
	"]": ["BracketRight", 221],
	"/": ["Slash", 191],
} as const;

/** Include the typed character: a plain shortcut in an input must still insert text. */
async function typeKey({ browser }: OpenedPage, key: keyof typeof keys) {
	const [code, windowsVirtualKeyCode] = keys[key];
	const event = { key, code, windowsVirtualKeyCode };
	await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event, text: key });
	await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
}

async function focusOn(started: OpenedPage, taskId: string) {
	await painted(started);
	assert.equal(
		await started.browser.evaluate(`document.activeElement.matches(${JSON.stringify(title(taskId))})`),
		true,
		taskId,
	);
	assert.deepEqual(await styleOf(started, card(taskId), ["outlineWidth", "outlineStyle"]), {
		outlineWidth: "2px",
		outlineStyle: "solid",
	});
}

async function inColumn(started: OpenedPage, hub: Hub, taskId: string, name: string) {
	await until(
		hub.snapshot,
		({ tasks }) => tasks.some((task) => task.taskId === taskId && task.column === name),
		within(`task in ${name}`, context),
	);
	await present(started, `${column(name)} ${card(taskId)}`);
}

async function closeDrawer(started: OpenedPage) {
	await started.browser.escape();
	await absent(started, drawer);
}

it(
	"T253 physical Board keys move visible focus, respect drawers and type normally in search",
	{ skip: BROWSER_SKIP },
	async () => {
		const { started, browser, hub, first, second } = await sample();
		for (const [key, task] of [
			["j", first],
			["j", second],
			["k", first],
		] as const) {
			await typeKey(started, key);
			await focusOn(started, task.taskId);
		}
		await browser.enter();
		await browser.settled(drawer);
		assert.ok((await browser.text(drawer)).includes(first.title));
		const before = hub.snapshot.value.tasks;
		for (const key of ["j", "]", "c"] as const) await typeKey(started, key);
		await painted(started);
		assert.equal(await browser.evaluate(`!!document.activeElement.closest('${drawer}')`), true);
		assert.equal(await browser.evaluate(`!!document.querySelector('form[aria-label="New task"]')`), false);
		assert.deepEqual(hub.snapshot.value.tasks, before);
		await closeDrawer(started);
		await focusOn(started, first.taskId);
		await typeKey(started, "]");
		await inColumn(started, hub, first.taskId, "in_progress");
		await focusOn(started, first.taskId);
		await typeKey(started, "c");
		await browser.wait(`document.activeElement.matches('form[aria-label="New task"] input[required]')`);
		await press(started, "Cancel");
		await typeKey(started, "/");
		await browser.wait(`document.activeElement.matches('input[type="search"]')`);
		for (const key of ["j", "c", "["] as const) await typeKey(started, key);
		assert.equal(await browser.evaluate("document.activeElement.value"), "jc[");
		await assertQuiet(started);
	},
);

async function startOffered(started: OpenedPage, taskId: string, expected: boolean) {
	await started.browser.click(title(taskId));
	await started.browser.settled(drawer);
	assert.equal((await started.browser.text(drawer)).includes("Start pipeline (Mark Ready)"), expected);
	await closeDrawer(started);
}

/** The fixture creates its calls file on the first request, not when installed. */
async function noProviderCalls() {
	const calls = await providerCalls().catch((error: NodeJS.ErrnoException) => {
		if (error.code === "ENOENT" && error.path?.endsWith("/calls")) return [];
		throw error;
	});
	assert.deepEqual(calls, []);
}

async function dragTo(started: OpenedPage, taskId: string, target: string, held?: () => Promise<void>) {
	const { browser } = started;
	const box = await browser.box(target);
	await browser.drag(`${card(taskId)} button[aria-haspopup="dialog"]`, box.x + box.width / 2, box.y + 18, held);
}

async function raised(started: OpenedPage, hub: Hub, taskId: string) {
	await typeKey(started, "p");
	await until(
		hub.snapshot,
		({ tasks }) => tasks.some((task) => task.taskId === taskId && task.priority === "medium"),
		within("priority raised from low", context),
	);
	await present(started, `${card(taskId)}[data-priority="medium"]`);
}

it(
	"T254 moving and reprioritizing a backlog task never starts the connected provider",
	{ skip: BROWSER_SKIP },
	async () => {
		const {
			started,
			hub,
			first: { taskId },
		} = await sample(true);
		assert.equal(hub.snapshot.value.providerStatus.state, "connected");
		assert.equal(hub.snapshot.value.providerStatus.providerCount, 1);
		const before = hub.snapshot.value.devflows.map((run) => run.runId);
		await typeKey(started, "j");
		await focusOn(started, taskId);
		await startOffered(started, taskId, true);
		await typeKey(started, "]");
		await inColumn(started, hub, taskId, "in_progress");
		await startOffered(started, taskId, false);
		await dragTo(started, taskId, column("review"));
		await inColumn(started, hub, taskId, "review");
		await startOffered(started, taskId, false);
		await raised(started, hub, taskId);
		assert.deepEqual(
			hub.snapshot.value.devflows.map((run) => run.runId),
			before,
		);
		await noProviderCalls();
		await assertQuiet(started);
	},
);

async function stationary(started: OpenedPage, taskId: string, updatedAtMs: number) {
	await painted(started);
	const latest = await hubOf(started);
	assert.equal(latest.snapshot.value.tasks.find((task) => task.taskId === taskId)?.updatedAtMs, updatedAtMs);
	assert.equal(
		await started.browser.evaluate(
			`!!document.querySelector('[data-hub-dragging], [data-hub-drop], [data-hub-drag-chip], ${drawer}')`,
		),
		false,
	);
}

it("T255 a mouse drag previews the destination and appends a card exactly once", { skip: BROWSER_SKIP }, async () => {
	const { started, browser, hub, first, second } = await sample();
	const target = column("in_progress");
	const before = await styleOf(started, target, ["backgroundColor"]);
	await dragTo(started, first.taskId, target, async () => {
		await painted(started);
		const { opacity } = await styleOf(started, card(first.taskId), ["opacity"]);
		assert.ok(Number(opacity) > 0 && Number(opacity) < 1, `drag opacity: ${opacity}`);
		const over = await styleOf(started, `${target}[data-hub-drop="over"]`, [
			"backgroundColor",
			"outlineWidth",
			"outlineStyle",
		]);
		assert.notEqual(over.backgroundColor, before.backgroundColor);
		assert.deepEqual([over.outlineWidth, over.outlineStyle], ["2px", "solid"]);
		const chip = '[data-hub-drag-chip][aria-hidden="true"]';
		const words = await browser.text(chip);
		const issue = await browser.text(`${card(first.taskId)} [data-hub-issue-key]`);
		assert.ok(issue && words.includes(first.title) && words.includes(issue), words);
		assert.equal(
			await browser.evaluate(
				`document.querySelector('${chip}').checkVisibility({ opacityProperty: true, visibilityProperty: true })`,
			),
			true,
		);
		const label = await browser.box(chip);
		const destination = await browser.box(target);
		assert.ok(
			Math.abs(label.x - destination.x - destination.width / 2) < 40 && Math.abs(label.y - destination.y - 18) < 40,
		);
	});
	await inColumn(started, hub, first.taskId, "in_progress");
	const order = await browser.evaluate(
		`[...document.querySelectorAll('${target} [data-hub-task]')].map(element => element.dataset.hubTask)`,
	);
	assert.deepEqual(order, [second.taskId, first.taskId]);
	const saved = hub.snapshot.value.tasks.find((task) => task.taskId === first.taskId);
	assert.ok(saved);
	await stationary(started, first.taskId, saved.updatedAtMs);
	await dragTo(started, first.taskId, target);
	await stationary(started, first.taskId, saved.updatedAtMs);
	await assertQuiet(started);
});

async function arrows(started: OpenedPage, hub: Hub, taskId: string, narrow: boolean) {
	await press(started, "Move Index notes as they change to Backlog");
	if (narrow) await press(started, "Backlog (2)");
	await inColumn(started, hub, taskId, "backlog");
	await press(started, "Move Index notes as they change to In progress");
	if (narrow) await press(started, "In progress (1)");
	await inColumn(started, hub, taskId, "in_progress");
}

async function touchCard(started: OpenedPage, taskId: string) {
	const { browser } = started;
	const selector = title(taskId);
	await present(started, selector);
	await browser.evaluate(`document.querySelector('${selector}').scrollIntoView({ block: 'center' })`);
	const box = await browser.box(selector);
	const across = box.x + box.width / 2;
	const down = box.y + box.height / 2;
	await browser.drag(selector, across + 70, down + 80, async () => {
		await painted(started);
		assert.equal(
			await browser.evaluate(`!!document.querySelector('[data-hub-dragging], [data-hub-drag-chip]')`),
			false,
		);
	});
	await browser.swipe(across, down, across + 65, down);
	assert.equal(
		await browser.evaluate(`!!document.querySelector('[data-hub-dragging], [data-hub-drag-chip], ${drawer}')`),
		false,
	);
	await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: across, y: down }] });
	await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
	await browser.settled(drawer);
	assert.ok((await browser.text(drawer)).includes("Index notes as they change"));
	await closeDrawer(started);
}

it(
	"T256 other lanes and Escape reject drops; arrows work at both widths and a tap opens the phone drawer",
	{ skip: BROWSER_SKIP },
	async () => {
		const { started, browser, hub, first, second, projectId } = await sample();
		const other = await hub.createProject({ title: "Billing" }, context);
		await hub.createTask({ projectId: other.projectId, title: "Send the bill", column: "done" }, context);
		const destination = (lane: string) => `[data-hub-swimlane="${lane}"] ${column("in_progress")}`;
		await present(started, destination(other.projectId));
		await dragTo(started, first.taskId, destination(other.projectId), async () => {
			await painted(started);
			assert.equal(await browser.evaluate(`!!document.querySelector('[data-hub-dragging]')`), true);
			assert.equal(await browser.evaluate(`!!document.querySelector('[data-hub-drop="over"]')`), false);
		});
		await stationary(started, first.taskId, first.updatedAtMs);
		await dragTo(started, first.taskId, destination(projectId), async () => {
			await present(started, '[data-hub-drop="over"]');
			await browser.escape();
			await absent(started, "[data-hub-dragging]");
		});
		await stationary(started, first.taskId, first.updatedAtMs);
		await arrows(started, hub, second.taskId, false);
		await browser.size(PHONE);
		await present(started, `${column("in_progress")} ${card(second.taskId)}`);
		await touchCard(started, second.taskId);
		await arrows(started, hub, second.taskId, true);
		await assertQuiet(started);
	},
);

async function listFits(started: OpenedPage, phone: boolean, skinned: boolean) {
	const { browser } = started;
	await browser.evaluate("document.fonts.ready.then(() => true)");
	await painted(started);
	await assertFits(started, "task list");
	const rows = await browser.evaluate<
		{ height: number; overflow: number; stacked: boolean }[]
	>(`[...document.querySelectorAll('[data-hub-row]')].map(row => {
		const title = row.querySelector('[data-hub-task-open]').getBoundingClientRect();
		const moves = row.querySelector('button[aria-label^="Move "]').getBoundingClientRect();
		return {height:row.getBoundingClientRect().height, overflow: row.scrollWidth - row.clientWidth, stacked: moves.top >= title.bottom};
	})`);
	assert.ok(rows.length >= 4);
	for (const row of rows) {
		assert.ok(row.overflow <= 1, JSON.stringify(row));
		assert.equal(row.stacked, phone);
		if (skinned && !phone) assert.ok(Math.abs(row.height - 36) <= 2, JSON.stringify(row));
	}
	await assertApart(started, "[data-hub-row]");
	await assertApart(
		started,
		'[data-hub-row] :is([data-hub-task-open], [data-hub-issue-key], button[aria-label^="Move "]), [data-hub-row] > div > :not(:has(button))',
	);
}

async function changeDisplay(started: OpenedPage) {
	const { browser } = started;
	await press(started, "Display");
	await browser.click('[aria-label="Sort by"] button:nth-of-type(2)');
	for (const name of ["Show priority", "Show due date", "Show tags", "Hide empty columns"])
		await browser.click(`[role="switch"][aria-label="${name}"]`);
	await browser.escape();
	await absent(started, '[aria-label="Sort by"]');
}

async function savedList(started: OpenedPage, order: readonly [string, string, string]) {
	const { browser } = started;
	await present(started, '[data-hub-view="list"]');
	await present(started, "[data-hub-display-changed]");
	await present(started, `${card(order[1])} [data-hub-tags]`);
	assert.equal(await browser.evaluate(`document.querySelectorAll('[data-hub-list-group]').length`), 3);
	assert.equal(await browser.evaluate(`!!document.querySelector('${column("backlog")}')`), false);
	assert.deepEqual(
		await browser.evaluate(
			`[...document.querySelectorAll('${column("in_progress")} [data-hub-row]')].map(row => row.dataset.hubTask)`,
		),
		order,
	);
	const labels = await browser.text(card(order[1]));
	assert.match(labels, /index/);
	assert.doesNotMatch(labels, /High|Due /);
}

for (const mode of ["all", "off"] as const) {
	it(
		`T257 List fits both widths and retains sorting, tags and hidden columns after reload (${mode})`,
		{ skip: BROWSER_SKIP },
		async () => {
			const { started, browser, hub, first, second, projectId } = await sample();
			if (mode === "off") await appearance(started, mode);
			assert.equal(await browser.evaluate(`!!document.querySelector('[data-hub-view="board"]')`), true);
			await press(started, "List");
			await present(started, "[data-hub-row]");
			const labels = await browser.text(card(second.taskId));
			assert.match(labels, /High/);
			assert.ok(second.dueDate && labels.includes(second.dueDate));
			await listFits(started, false, mode === "all");
			await typeKey(started, "j");
			await focusOn(started, first.taskId);
			await browser.enter();
			await browser.settled(drawer);
			assert.ok((await browser.text(drawer)).includes(first.title));
			await closeDrawer(started);
			await typeKey(started, "]");
			await inColumn(started, hub, first.taskId, "in_progress");
			await focusOn(started, first.taskId);
			await raised(started, hub, first.taskId);
			const urgent = await hub.createTask(
				{ projectId, title: "Fix the index", priority: "urgent", column: "in_progress" },
				context,
			);
			await present(started, card(urgent.taskId));
			await changeDisplay(started);
			const order = [urgent.taskId, second.taskId, first.taskId] as const;
			await savedList(started, order);
			await browser.reload();
			await savedList(started, order);
			await browser.size(PHONE);
			await listFits(started, true, mode === "all");
			await assertQuiet(started);
		},
	);
}
