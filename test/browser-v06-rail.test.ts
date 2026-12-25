// The coding rail with the hub's runs in it, in Chromium on a real server: what the group says as a run goes on, and
// that the rail's own rows, menus and ways in work beside it. Runs with `npm run test:browser`.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, sleep } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, PHONE } from "@earendil-works/pi-roam/v1/testing";
import {
	appearance,
	asGuest,
	assertApart,
	assertFits,
	assertQuiet,
	chatOn,
	closed,
	ENTRY,
	ghAnswers,
	gone,
	type Hub,
	has,
	holdsFocus,
	hubOf,
	opened,
	openSession,
	press,
	providerCalls,
	providerReports,
	runAtGate,
	runReaches,
	sessionOn,
	shot,
	shows,
	styleOf,
} from "./browser-kit.ts";

afterEach(closed);

const TITLE = "Payments API redesign for every country that we sell in";
const BRANCH = "feat/payments-v2-with-a-rather-long-name";
const PR = "https://github.com/example/search/pull/128";
const GROUP = "[data-hub-rail-runs]";
const RUN = "[data-hub-rail-run]";
const SCROLL = "[data-coding-rail-scroll]";
const check = (conclusion: string) => ({ __typename: "CheckRun", status: "COMPLETED", conclusion });
const OPEN_PR = { state: "OPEN", isDraft: false, mergeable: "MERGEABLE" };

const rowSays = ({ browser }: OpenedPage, words: string) =>
	browser.wait(`document.querySelector('${RUN}')?.innerText.includes(${JSON.stringify(words)})`);

/** Nothing in the group is cut off by the rail, and the rail doesn't scroll sideways. */
async function assertRailHolds({ browser }: OpenedPage): Promise<void> {
	const over = await browser.evaluate<string[]>(`(() => {
		const rail = document.querySelector("${SCROLL}");
		const { left, right } = rail.getBoundingClientRect();
		const wide = [...document.querySelectorAll("${GROUP}, ${GROUP} *")].filter((one) => {
			const box = one.getBoundingClientRect();
			return box.width > 0 && (box.left < left - 1 || box.right > right + 1);
		});
		return [...(rail.scrollWidth > rail.clientWidth + 1 ? ["the rail scrolls"] : []), ...wide.map((one) => one.outerHTML.slice(0, 120))];
	})()`);
	assert.deepEqual(over, []);
}

/** Drags the rail's border until the rail is that wide. */
async function railWide({ browser }: OpenedPage, width: number): Promise<void> {
	const { x, y, height } = await browser.box("[data-coding-splitter]");
	const rail = await browser.box("[data-coding-sidebar]");
	await browser.drag("[data-coding-splitter]", x + width - rail.width, y + height / 2);
	await browser.wait(
		`Math.abs(document.querySelector("[data-coding-sidebar]").getBoundingClientRect().width - ${width}) <= 12`,
	);
}

/** Chooses from the menu of a session's row, which its ⋯ opens under the pointer. */
async function fromMenu({ browser }: OpenedPage, session: SessionId, action: string): Promise<void> {
	const row = `[data-coding-row="${session}"]`;
	await browser.settled(row);
	const { x, y, width, height } = await browser.box(row);
	await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + width / 2, y: y + height / 2 });
	const more = `:has(> ${row}, > * > ${row}) [data-coding-more]`;
	await browser.click(more);
	await browser.wait(`document.querySelector("[data-coding-menu]")`);
	await browser.click(`[data-coding-menu] [data-coding-action$="${action}"]`);
	await browser.wait(`document.querySelector("[data-coding-menu]") === null`);
}

it("T259 a run at its gate shows in the coding rail, up to its approval", { skip: BROWSER_SKIP }, async () => {
	await ghAnswers({ ...OPEN_PR, statusCheckRollup: [check("SUCCESS"), check("FAILURE")] });
	const started = await opened(DESKTOP, { withProvider: true, isQuick: true });
	const { browser } = started;
	const hub = await hubOf(started);
	const session = await sessionOn(started, "Pinned work");
	await openSession(started, session);
	await fromMenu(started, session, "pin");
	await has(started, "[data-coding-pinned]");
	await has(started, "[data-coding-places]");
	assert.equal(await browser.evaluate(`document.querySelector("${GROUP}")`), null);
	await browser.evaluate(`window.isSamePage = true`);

	const { runId } = await runAtGate(hub, TITLE, { branch: BRANCH });
	for (const words of [TITLE, "Awaiting approval", BRANCH]) await rowSays(started, words);
	assert.equal(await browser.text(`${GROUP} [role="group"] > :first-child`), "Work Hub");
	const order = await browser.evaluate<string[]>(
		`[...document.querySelectorAll("[data-coding-pinned], ${GROUP}, [data-coding-places]")].map((one) => Object.keys(one.dataset)[0])`,
	);
	assert.deepEqual(order, ["codingPinned", "hubRailRuns", "codingPlaces"]);
	const label = ["color", "fontSize", "paddingLeft", "height"];
	assert.deepEqual(
		await styleOf(started, `${GROUP} [role="group"] > :first-child`, label),
		await styleOf(started, "[data-coding-pinned-label]", label),
		"its label is as Pinned's",
	);

	await providerReports({ branch: BRANCH, prUrl: PR });
	for (const words of ["PR Open", "CI 1/2"]) await rowSays(started, words);
	await ghAnswers({ ...OPEN_PR, statusCheckRollup: [check("SUCCESS"), check("SUCCESS")] });
	await hub.syncPrStatus({ runId }, context);
	await rowSays(started, "CI 2/2");
	assert.equal(await browser.evaluate("window.isSamePage"), true, "without a reload");
	await assertRailHolds(started);
	await railWide(started, 240);
	await assertRailHolds(started);
	await assertFits(started, "beside a narrow rail");
	await shot(started, "v06-rail-gate");

	await browser.click(`${RUN} > a`);
	await has(started, `[data-hub-run="${runId}"]`);
	assert.match(await browser.evaluate<string>("location.pathname"), new RegExp(`/devflow/${runId}$`));
	await browser.back();
	await rowSays(started, "Awaiting approval");
	await browser.click(`${RUN} > a`);
	await press(started, "Approve & continue");
	await runReaches(hub, "completed");
	await press(started, "Back to chat");
	await has(started, "[data-coding-pinned]");
	await gone(started, GROUP);
	await assertQuiet(started);
});

/** Where a session's row has its mark and its time, from the row's own start, and how wide they are. */
const endOf = ({ browser }: OpenedPage, session: SessionId) =>
	browser.evaluate<Record<string, readonly number[]>>(`(() => {
		const item = document.querySelector('[data-coding-item="${session}"]');
		const from = item.getBoundingClientRect();
		const placed = (one) => {
			const { left, top, height } = one.getBoundingClientRect();
			return [left - from.left, top - from.top, height].map(Math.round);
		};
		return Object.fromEntries(["[data-coding-status]", "[data-coding-session-time]", "[data-coding-row-name]"].map(
			(part) => [part, [...item.querySelectorAll(part)].flatMap(placed)],
		));
	})()`);

const pointerAway = ({ browser }: OpenedPage) =>
	browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 900, y: 500 });

it("T260 the rail's own rows, menus and ways in work beside the group", { skip: BROWSER_SKIP }, async () => {
	const started = await opened(DESKTOP, { withProvider: true, isQuick: true, withChat: true, appearance: "off" });
	const { browser } = started;
	const hub = await hubOf(started);
	const { session } = await chatOn(started);
	const item = `[data-coding-item="${session}"]`;
	await has(started, `${item} [data-coding-session-time]`);
	await pointerAway(started);
	const before = await endOf(started, session);
	assert.equal(before["[data-coding-session-time]"]?.length, 3);
	await runAtGate(hub, TITLE, { branch: BRANCH });
	for (const [index, mode] of (["off", "all"] as const).entries()) {
		await browser.click(ENTRY);
		await appearance(started, mode);
		await openSession(started, session);
		await has(started, GROUP);
		await pointerAway(started);
		if (mode === "off") assert.deepEqual(await endOf(started, session), before);

		await fromMenu(started, session, "pin");
		await has(started, `[data-coding-pinned-item="${session}"]`);
		await gone(started, item);
		await fromMenu(started, session, "unpin");
		await has(started, item);
		await gone(started, "[data-coding-pinned]");

		const name = `Search index, ${mode}`;
		await fromMenu(started, session, "rename");
		// The field has its name selected; a click would lose that.
		await holdsFocus(started, "[data-coding-rename]");
		await browser.call("Input.insertText", { text: name });
		await browser.enter();
		await browser.wait(`document.querySelector('${item} [data-coding-row-name]')?.textContent === "${name}"`);

		await browser.click("[data-coding-new]");
		await browser.type("[data-coding-start-composer] [data-message]", `New work, ${mode}`);
		await browser.click("[data-coding-start-composer] [data-composer-send]");
		await browser.wait(`document.querySelectorAll('[data-coding-item-of="session"]').length === ${index + 2}`);
		for (const way of [ENTRY, '[data-coding-rail-actions] [aria-label^="Search"]', GROUP]) await has(started, way);
		await shot(started, `v06-rail-beside-${mode}`);
		await browser.click("[data-coding-rail-collapse]");
		await has(started, "[data-coding-compact-top]");
		await assertFits(started, "a rail put away");
		await browser.click("[data-coding-rail-collapse]");
		await has(started, GROUP);
	}
	await browser.size(PHONE);
	await browser.click("[data-coding-rail-open]");
	await has(started, `[data-coding-drawer] ${RUN}`);
	await browser.settled("[data-coding-drawer]");
	await assertRailHolds(started);
	await assertFits(started, "a phone's drawer");
	await shot(started, "v06-rail-phone");
	await assertQuiet(started);
});

const HUB_REMOTE = "minty.work-hub.hub";
const sent = ({ browser }: OpenedPage) => browser.evaluate<string[]>("window.testSent");
const KEPT = ["chat-width", "board-view", "board-display"].map((slot) => `minty.work-hub.${slot}`);

it("T261 someone else on the server gets nothing of the hub", { skip: BROWSER_SKIP }, async () => {
	const started = await opened(DESKTOP, { withProvider: true, isQuick: true });
	const hub = await hubOf(started);
	const session = await sessionOn(started, "Shared work");
	await runAtGate(hub, TITLE, { branch: BRANCH });
	await openSession(started, session);
	await has(started, GROUP);
	assert.ok(
		(await sent(started)).some((one) => one.includes(HUB_REMOTE)),
		"the owner's page asks for the hub",
	);

	const guest = await asGuest(started, session);
	await openSession(guest, session);
	await has(guest, `[data-coding-row="${session}"]`);
	for (const path of [`/?app=minty.work-hub.app`, "/-/devflow?app=minty.work-hub.app"]) {
		await guest.open(path);
		await shows(guest, "Not available");
		for (const own of [GROUP, ENTRY, "[data-hub-task]"])
			assert.equal(await guest.browser.evaluate(`document.querySelector('${own}')`), null, own);
	}
	const asked = await sent(guest);
	assert.ok(asked.length > 0);
	assert.deepEqual(
		asked.filter((one) => one.includes(HUB_REMOTE)),
		[],
	);
	const keys = await guest.browser.evaluate<string[]>(
		`[...Object.keys(localStorage), ...Object.keys(sessionStorage)]`,
	);
	assert.deepEqual(
		keys.filter((key) => KEPT.some((slot) => key.includes(slot))),
		[],
	);
	await assertQuiet(guest);
	await assertQuiet(started);
});

const STRIP = "[data-hub-run-facts]";
const OUT = { target: "_blank", rel: "noopener noreferrer" };

/** The strip stands just before the form that decides, says all of it, and lies inside `outer`. */
async function assertStrip(started: OpenedPage, outer: string): Promise<void> {
	const { browser } = started;
	const strip = `${outer} ${STRIP}`;
	await has(started, `${strip} [data-hub-fact="ci"]`);
	await has(started, `${outer} form button[type="submit"]`);
	const placed = await browser.evaluate<object>(`(() => {
		const strip = document.querySelector('${strip}');
		const submit = document.querySelector('${outer} form button[type="submit"]');
		const [around, box] = [strip.parentElement, strip].map((one) => one.getBoundingClientRect());
		return {
			isNext: strip.nextElementSibling.contains(submit),
			isAbove: box.bottom <= submit.getBoundingClientRect().top,
			isInside: box.left >= around.left - 1 && box.right <= around.right + 1 && strip.scrollWidth <= strip.clientWidth + 1,
		};
	})()`);
	assert.deepEqual(placed, { isNext: true, isAbove: true, isInside: true }, outer);
	const links = await browser.evaluate<object[]>(
		`[...document.querySelectorAll('${strip} a')].map(({ href, target, rel }) => ({ href, target, rel }))`,
	);
	assert.deepEqual(
		links,
		["", "/files", "/checks"].map((page) => ({ href: `${PR}${page}`, ...OUT })),
	);
	await assertApart(started, `${strip} :is(a, button)`);
	await assertFits(started, outer);
}

/** Opens a run at its gate whose pull request has been asked about. */
async function atGate() {
	await ghAnswers({ ...OPEN_PR, statusCheckRollup: [check("SUCCESS"), check("FAILURE")] });
	const started = await opened(DESKTOP, { withProvider: true, isQuick: true });
	const hub = await hubOf(started);
	await runAtGate(hub, TITLE, { branch: BRANCH, prUrl: PR });
	return { started, browser: started.browser, hub };
}

/** Presses "Approve & continue" in `outer`, which its provider is told once. */
async function approve(started: OpenedPage, hub: Hub, outer: string): Promise<void> {
	await started.browser.click(`${outer} form button[type="submit"]`);
	await runReaches(hub, "completed");
	// Long enough for a second one to come, at the pace of the copy.
	await sleep(400, context);
	assert.equal(hub.snapshot.value.devflows[0]?.decisions.length, 1);
	assert.deepEqual(await providerCalls(), ["start", "approveDesign"]);
	await assertQuiet(started);
}

/** Headless Chromium asks before the clipboard is used: allows it on this page alone. */
async function letCopy({ browser, origin }: OpenedPage): Promise<void> {
	const { targetInfo } = (await browser.call("Target.getTargetInfo")) as {
		readonly targetInfo: { readonly browserContextId: string };
	};
	const permissions = ["clipboardReadWrite", "clipboardSanitizedWrite"];
	const { browserContextId } = targetInfo;
	await browser.call("Browser.grantPermissions", { permissions, origin, browserContextId });
}

const CARD = "[data-hub-run]";
const REQUEST = "[data-hub-gate-request]";

it("T263 the facts stand just before a gate on its card, which is approved once", { skip: BROWSER_SKIP }, async () => {
	const { started, browser, hub } = await atGate();
	await browser.click(ENTRY);
	await press(started, "Approvals");
	await assertStrip(started, CARD);
	await shot(started, "v06-facts-card");
	await letCopy(started);
	await browser.click(`${CARD} [data-hub-fact="branch"] button`);
	await has(started, `${CARD} [data-hub-fact="branch"] [data-copy-state="copied"]`);
	assert.equal(await browser.evaluate("navigator.clipboard.readText()"), BRANCH);
	await browser.size(PHONE);
	await assertStrip(started, CARD);
	await shot(started, "v06-facts-card-phone");
	await approve(started, hub, CARD);
});

it("T263 Pi Roam's inbox has the same facts before the same gate", { skip: BROWSER_SKIP }, async () => {
	const { started, browser, hub } = await atGate();
	await started.open("/-/~inbox?app=pi.coding.app");
	await browser.click("[data-coding-inbox-row]");
	await assertStrip(started, REQUEST);
	await shot(started, "v06-facts-inbox");
	await approve(started, hub, REQUEST);
});
