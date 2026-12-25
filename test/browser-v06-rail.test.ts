// The coding rail with the hub's runs in it, in Chromium on a real server: what the group says as a run goes on, and
// that the rail's own rows, menus and ways in work beside it. Runs with `npm run test:browser`.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, type OpenedPage } from "@earendil-works/pi-roam/v1/testing";
import {
	assertFits,
	assertQuiet,
	closed,
	ghAnswers,
	gone,
	has,
	hubOf,
	opened,
	openSession,
	press,
	providerReports,
	runAtGate,
	runReaches,
	sessionOn,
	shot,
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
