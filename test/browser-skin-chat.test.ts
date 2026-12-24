// Pi's own chat, in Chromium with a scripted model and a fresh server for each case.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { BROWSER_SKIP, Browser, DESKTOP, type OpenedPage, person } from "@earendil-works/pi-roam/v1/testing";
import {
	addView,
	appearance,
	assertFits,
	assertQuiet,
	attachFile,
	chatOn,
	closed,
	dragTab,
	ENTRY,
	opened,
	openSession,
	press,
	styleOf,
} from "./browser-kit.ts";

afterEach(closed);

const SIDEBAR = "[data-coding-sidebar]";
const TABS = "[data-pane-tabs]";
const FIELD = "[data-composer-field]";
const ANSWER = "[data-transcript-answer]";
const FOOT = "[data-transcript-answer-foot]";
const SHELL = [SIDEBAR, TABS, FIELD, "body"];
const ready = ({ browser }: OpenedPage) =>
	browser.wait(`document.querySelector('${FOOT}') && document.querySelector('${FIELD}')`);
const full = ({ browser }: OpenedPage) =>
	browser.evaluate<boolean>(`[...document.documentElement.classList].some(name => name.endsWith("_full"))`);
async function neutral(started: OpenedPage) {
	const { browser } = started;
	await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
	await browser.wait(`document.querySelector('[data-composer-field]').getAnimations().length === 0`);
}
async function shellStyles(started: OpenedPage) {
	await neutral(started);
	return Promise.all(SHELL.map((selector) => styleOf(started, selector, ["backgroundColor", "fontFamily"])));
}

it(
	"T175 the owner starts with the whole skin and can put it away and bring it back across reloads",
	{ skip: BROWSER_SKIP },
	async () => {
		const started = await opened(DESKTOP, { withChat: true });
		const { browser } = started;
		const { session } = await chatOn(started);
		assert.equal(await full(started), true);
		const skinned = await shellStyles(started);
		let standard: typeof skinned | undefined;
		for (const mode of ["hub", "off", "all"] as const) {
			await browser.click(ENTRY);
			await appearance(started, mode);
			assert.equal(await full(started), mode === "all");
			await browser.reload();
			await browser.wait(`document.querySelector('[data-hub-appearance]')`);
			assert.equal(
				await browser.evaluate(`document.querySelector('[data-hub-appearance]').dataset.hubAppearance`),
				mode,
			);
			await openSession(started, session);
			await ready(started);
			assert.equal(await full(started), mode === "all");
			const current = await shellStyles(started);
			if (mode === "hub") standard = current;
			assert.deepEqual(current, mode === "all" ? skinned : standard);
			if (mode === "off") assert.equal((await styleOf(started, ":root", ["--wh-canvas"]))["--wh-canvas"], "");
		}
		assert.ok(standard);
		for (const [index, style] of skinned.entries()) {
			assert.notEqual(style.backgroundColor, standard[index]?.backgroundColor, SHELL[index]);
			assert.notEqual(style.fontFamily, standard[index]?.fontFamily, SHELL[index]);
		}
		await assertQuiet(started);
	},
);

const TITLE = "[data-title-bar]";
const ROW = '[data-coding-item] > :has(> [data-coding-row][aria-current="page"])';
const TAB = "[data-pane-tab][data-active]";
const SEND = "[data-composer-send]";

/** As in openPage, but an independent browser for another person on the same test server. */
async function asGuest(started: OpenedPage, session: SessionId) {
	const { server, origin } = started;
	const root = await server.host.root(async (scope) => (await scope.get(Things, {})).pi({}, scope), context);
	const guest = await person(server, { name: "Reader", in: [root, session] }, context);
	const issued = await server.host.root(
		async (scope) =>
			(await scope.get(SignIns, {})).issue(
				{
					person: guest.person,
					name: guest.name,
					provider: "test",
					subject: guest.person,
					label: "browser test",
					kind: "browser",
				},
				scope,
			),
		context,
	);
	const browser = await Browser.start();
	try {
		await browser.size(DESKTOP);
		await browser.open(`${origin}/_pi-roam/signed-in`);
		await browser.evaluate(
			`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(issued.token)})`,
		);
		await browser.open(await started.browser.evaluate<string>("location.href"));
		const page = { ...started, browser, as: guest };
		await ready(page);
		assert.equal(await full(page), false);
		const styles = await standardShell(page);
		await assertQuiet(page);
		return styles;
	} finally {
		await browser.close();
	}
}

async function standardShell(started: OpenedPage) {
	await neutral(started);
	const properties = ["backgroundColor", "color", "fontFamily", "fontSize", "borderRadius", "width", "height"];
	return Promise.all(
		[TITLE, SIDEBAR, ROW, TAB, ANSWER, FIELD, SEND].map((selector) => styleOf(started, selector, properties)),
	);
}

/** Resolve the stock tokens as colours, not as their light-dark() expressions. */
async function standardHub(started: OpenedPage) {
	const { browser } = started;
	await browser.click(ENTRY);
	await press(started, "Load sample project");
	await browser.wait(`document.querySelector('[data-hub-task]')`);
	const palette = await browser.evaluate<
		string[]
	>(`["background-surface","background-fill-secondary","border-secondary"].map(name=>{
 const probe=document.createElement("span");
 document.documentElement.append(probe);
 probe.style.color="var(--semantic-color-"+name+")";
 const color=getComputedStyle(probe).color;
 probe.remove();
 return color;
 })`);
	const [surface, fill, border] = palette;
	const card = await styleOf(started, "[data-hub-task]", ["backgroundColor", "borderTopColor"]);
	assert.deepEqual(card, { backgroundColor: surface, borderTopColor: border });
	const column = await styleOf(started, "[data-hub-column]", ["backgroundColor", "borderRightColor"]);
	assert.deepEqual(column, { backgroundColor: fill, borderRightColor: border });
	const nav = await styleOf(started, 'nav[aria-label="Work Hub views"]', ["borderRightColor", "backgroundColor"]);
	assert.deepEqual(nav, { borderRightColor: border, backgroundColor: "rgba(0, 0, 0, 0)" });
	await browser.click('[data-hub-task] [aria-haspopup="dialog"]');
	await browser.settled("[data-hub-drawer]");
	assert.equal((await styleOf(started, "[data-hub-drawer]", ["backgroundColor"])).backgroundColor, surface);
}

it(
	"T176 standard matches a guest on the same server and restores the hub's stock colours",
	{ skip: BROWSER_SKIP },
	async () => {
		const started = await opened(DESKTOP, { withChat: true, appearance: "off" });
		const { session } = await chatOn(started);
		assert.deepEqual(await standardShell(started), await asGuest(started, session));
		await standardHub(started);
		await assertQuiet(started);
	},
);

const CLEAR = "rgba(0, 0, 0, 0)";
const MARKDOWN = `${ANSWER} [data-transcript-markdown]`;

it(
	"T177 the desktop conversation centres prose, keeps my bubble on the right and frames tool code",
	{ skip: BROWSER_SKIP },
	async () => {
		const started = await opened(DESKTOP, { withChat: true });
		const { browser } = started;
		await assertFits(started, "start");
		await chatOn(started);
		await assertFits(started, "chat");
		const column = await browser.box(ANSWER);
		const transcript = await browser.box("[data-transcript]");
		assert.ok(Math.abs(column.width - 736) <= 1, `column: ${column.width}`);
		assert.ok(
			Math.abs(column.x + column.width / 2 - transcript.x - transcript.width / 2) <= 1,
			"centred in the chat",
		);
		const bubble = '[data-transcript-user="own"] > div';
		const own = await browser.box(bubble);
		assert.ok(own.x > column.x && Math.abs(own.x + own.width - column.x - column.width) <= 1, "right aligned");
		assert.deepEqual(await styleOf(started, bubble, ["backgroundColor", "borderRadius"]), {
			backgroundColor: "rgb(238, 239, 241)",
			borderRadius: "16px",
		});
		assert.equal((await styleOf(started, MARKDOWN, ["backgroundColor"])).backgroundColor, CLEAR);
		const prose = await styleOf(started, `${MARKDOWN} p`, ["fontSize", "lineHeight", "fontFamily"]);
		assert.equal(prose.fontSize, "14px");
		assert.equal(prose.lineHeight, "23px");
		assert.match(prose.fontFamily ?? "", /Inter/);
		const code = await styleOf(started, `${MARKDOWN} pre code`, ["fontSize", "fontFamily"]);
		assert.match(code.fontFamily ?? "", /monospace/);
		assert.equal(code.fontSize, "13px");
		await browser.click("[data-transcript-activity]");
		await browser.click('[data-transcript-step="codemode"] button');
		await browser.wait(`document.querySelector('[data-step-code]')`);
		assert.deepEqual(await styleOf(started, "[data-step-code]", ["borderWidth", "borderStyle", "borderRadius"]), {
			borderWidth: "1px",
			borderStyle: "solid",
			borderRadius: "8px",
		});
		await assertQuiet(started);
	},
);

async function hitAreas(started: OpenedPage) {
	const { browser } = started;
	return {
		title: (await browser.box(TITLE)).height,
		width: (await browser.box(SIDEBAR)).width,
		tab: await styleOf(started, TAB, ["height", "minWidth"]),
		saved: (await styleOf(started, SIDEBAR, ["--rail-width"]))["--rail-width"],
	};
}

async function checkCapsule(started: OpenedPage) {
	const capsule = await styleOf(started, TAB, ["inset", "borderRadius", "zIndex", "backgroundColor"], "::before");
	assert.deepEqual(capsule, {
		inset: "6px 2px",
		borderRadius: "6px",
		zIndex: "-1",
		backgroundColor: "rgba(0, 0, 0, 0.07)",
	});
	const label = `${TAB} [data-pane-title]`;
	assert.deepEqual(await styleOf(started, label, ["fontSize", "color"]), {
		fontSize: "12px",
		color: "rgb(40, 42, 48)",
	});
	assert.equal(
		await started.browser.evaluate(`(() => {
 const title=document.querySelector('${label}'); const bounds=title.getBoundingClientRect();
 return title.checkVisibility({opacityProperty:true}) && title.contains(document.elementFromPoint(bounds.x+bounds.width/2,bounds.y+bounds.height/2));
 })()`),
		true,
	);
}

it(
	"T178 a denser rail, capsule tabs and composer keep the stock hit areas and rail width",
	{ skip: BROWSER_SKIP },
	async () => {
		const started = await opened(DESKTOP, { withChat: true, appearance: "off" });
		const { browser } = started;
		const { session } = await chatOn(started);
		const standard = await hitAreas(started);
		await browser.click(ENTRY);
		await appearance(started, "all");
		await openSession(started, session);
		await ready(started);
		await browser.type("[data-message]", "Continue");
		await neutral(started);
		assert.deepEqual(await hitAreas(started), standard);
		// In a shared title row the transparent header must leave the tabs underneath visible.
		for (const selector of [`${TITLE} [data-title-bar-slot="end"]`, SIDEBAR, TABS]) {
			assert.equal(
				(await styleOf(started, selector, ["backgroundColor"])).backgroundColor,
				"rgb(244, 245, 247)",
				selector,
			);
		}
		assert.equal((await styleOf(started, "body", ["backgroundColor"])).backgroundColor, "rgb(251, 251, 251)");
		assert.deepEqual(await styleOf(started, ROW, ["backgroundColor", "height"]), {
			backgroundColor: "rgba(0, 0, 0, 0.07)",
			height: "32px",
		});
		assert.equal((await styleOf(started, "[data-coding-row]", ["fontSize"])).fontSize, "13px");
		await checkCapsule(started);
		assert.deepEqual(
			await styleOf(started, FIELD, ["borderRadius", "backgroundColor", "borderWidth", "borderStyle"]),
			{ borderRadius: "16px", backgroundColor: "rgb(255, 255, 255)", borderWidth: "1px", borderStyle: "solid" },
		);
		const send = await styleOf(started, SEND, ["borderRadius", "width", "height", "backgroundColor"]);
		assert.equal(send.width, "32px");
		assert.equal(send.height, "32px");
		assert.ok(Number.parseFloat(send.borderRadius ?? "") >= 16);
		assert.equal(send.backgroundColor, "rgb(81, 95, 202)");
		await assertQuiet(started);
	},
);

const HUB_VIEW = "minty.work-hub.side-pane";
const FILES = "pi.files.pane";
const HUB_TAB = `[data-pane-tab="side:${HUB_VIEW}"]`;
const FILES_TAB = `[data-pane-tab="side:${FILES}"]`;
const PANE = "[data-hub-side-pane]";
const PROMPT = "[data-message]";
const COPY = `${FOOT} [data-copy-state]`;
const QUOTE = `${FOOT} [data-transcript-quote]`;
const visible = ({ browser }: OpenedPage, selector: string) =>
	browser.wait(
		`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({opacityProperty:true,visibilityProperty:true})`,
	);
const gone = ({ browser }: OpenedPage, selector: string) =>
	browser.wait(`!document.querySelector(${JSON.stringify(selector)})`);

async function pointer({ browser }: OpenedPage, selector: string, gesture: "hover" | "middle" | "right" | "double") {
	const box = await browser.box(selector);
	const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
	if (gesture === "hover") return;
	const button = gesture === "double" ? "left" : gesture;
	for (const clickCount of gesture === "double" ? [1, 2] : [1]) {
		for (const type of ["mousePressed", "mouseReleased"])
			await browser.call("Input.dispatchMouseEvent", { type, ...point, button, clickCount });
	}
}

async function tabKey({ browser }: OpenedPage) {
	for (const type of ["keyDown", "keyUp"])
		await browser.call("Input.dispatchKeyEvent", { type, key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
}

/** Headless Chromium prompts for clipboard access; limit it to this disposable page and loopback origin. */
async function enableCopy({ browser, origin }: OpenedPage) {
	const details = await browser.call("Target.getTargetInfo");
	assert.ok(details && typeof details === "object" && "targetInfo" in details);
	const { targetInfo } = details;
	assert.ok(targetInfo && typeof targetInfo === "object" && "browserContextId" in targetInfo);
	await browser.call("Browser.grantPermissions", {
		permissions: ["clipboardSanitizedWrite"],
		origin,
		browserContextId: targetInfo.browserContextId,
	});
}

async function answerActions(started: OpenedPage) {
	const { browser } = started;
	await neutral(started);
	await visible(started, `${FOOT} time`);
	assert.match(await browser.text(`${FOOT} time`), /\d+:\d+/);
	assert.equal(
		await browser.evaluate(`document.querySelector('${COPY}').checkVisibility({opacityProperty:true})`),
		false,
	);
	await browser.evaluate(`document.querySelector('${MARKDOWN} a').focus()`);
	await tabKey(started);
	await visible(started, `${COPY}:focus-visible`);
	await tabKey(started);
	await visible(started, `${QUOTE}:focus-visible`);
	await browser.click(PROMPT);
	await pointer(started, ANSWER, "hover");
	await visible(started, COPY);
	await visible(started, QUOTE);
	await enableCopy(started);
	await browser.click(COPY);
	await browser.wait(`document.querySelector('${COPY}').dataset.copyState !== "idle"`);
	assert.equal(await browser.evaluate(`document.querySelector('${COPY}').dataset.copyState`), "copied");
	await visible(started, `${FOOT} [data-copy-state="copied"]`);
	assert.equal(await browser.evaluate(`document.activeElement.matches('${PROMPT}')`), true);
	await browser.click(QUOTE);
	await visible(started, `${PROMPT} [data-chip-kind="quote"]`);
	assert.match(await browser.text(PROMPT), /Search index/);
	assert.equal(await browser.evaluate(`document.activeElement.matches('${PROMPT}')`), true);
}

async function keepFile(started: OpenedPage) {
	const { browser } = started;
	await browser.click('[data-transcript-user] [data-file-chip="name"]');
	const pending = '[data-pane-pending] [role="tab"]';
	await browser.settled(pending);
	assert.match(await browser.text(pending), /LICENSE/);
	await pointer(started, pending, "double");
	await gone(started, "[data-pane-pending]");
	const file = '[data-pane-tab^="side:pi.files.file/"]';
	assert.match(await browser.text(file), /LICENSE/);
	await browser.click(`${file} [data-pane-close]`);
	await gone(started, file);
}

async function moveTabs(started: OpenedPage) {
	const { browser } = started;
	await addView(started, FILES);
	await visible(started, FILES_TAB);
	await addView(started, HUB_VIEW);
	await visible(started, PANE);
	await browser.click(`${FILES_TAB} [role=tab]`);
	await visible(started, `${FILES_TAB}[data-active]`);
	await browser.click(`${HUB_TAB} [role=tab]`);
	await visible(started, PANE);
	await pointer(started, `${HUB_TAB} [role=tab]`, "right");
	await visible(started, "[data-pane-menu] [role=menuitem]");
	assert.match(await browser.text("[data-pane-menu]"), /Close/);
	await browser.escape();
	await gone(started, "[data-pane-menu]");
	await visible(started, `${FILES_TAB} ~ ${HUB_TAB}`);
	await dragTab(started, HUB_TAB, FILES_TAB, "before");
	await visible(started, `${HUB_TAB} ~ ${FILES_TAB}`);
	await dragTab(started, HUB_TAB, `[data-pane-body]:has(${PANE})`, "bottom");
	await browser.wait(`document.querySelectorAll('[data-pane-group]').length === 3`);
	assert.ok((await browser.box(HUB_TAB)).y > (await browser.box(FILES_TAB)).y);
	await pointer(started, `${HUB_TAB} [role=tab]`, "middle");
	await gone(started, HUB_TAB);
	await browser.click(`${FILES_TAB} [data-pane-close]`);
	await gone(started, FILES_TAB);
	assert.equal(await browser.evaluate(`document.querySelectorAll('[data-pane-tab]').length`), 1);
}

it(
	"T179 tabs still switch, reorder, split, pin and close; answer actions keep the composer's focus",
	{ skip: BROWSER_SKIP },
	async () => {
		const started = await opened({ ...DESKTOP, width: 1800 }, { withChat: true });
		const { session } = await chatOn(started);
		await answerActions(started);
		await attachFile(started);
		await started.browser.click(SEND);
		await started.browser.wait(`document.body.innerText.includes('The index is ready.')`);
		await keepFile(started);
		await moveTabs(started);
		await started.browser.click(ENTRY);
		await appearance(started, "off");
		await openSession(started, session);
		await ready(started);
		await keepFile(started);
		await moveTabs(started);
		await assertQuiet(started);
	},
);

const SCROLLER = "[data-transcript-scroller]";
const DRAFT = "Which entries are ready?\nPlease group them by date.";

async function nextAppearance(started: OpenedPage, expected: "all" | "hub" | "off") {
	const { browser } = started;
	await browser.click("[data-command-menu-button]");
	await browser.type('[data-command-menu] [role="combobox"]', "Switch appearance");
	await browser.wait(
		`document.querySelector('[data-command-menu]').innerText.includes('Work Hub: Switch appearance')`,
	);
	await browser.enter();
	await gone(started, "[data-command-menu]");
	assert.equal(
		await browser.evaluate(`document.querySelector('${PANE}')?.getAttribute('data-hub-skin')`),
		expected === "off" ? null : expected,
	);
	assert.equal(await full(started), expected === "all");
}

async function verifyDraft(started: OpenedPage) {
	const { browser } = started;
	await visible(started, PANE);
	assert.equal(await browser.text(PROMPT), DRAFT);
	assert.equal(await browser.evaluate(`document.querySelector('${SCROLLER}').scrollTop`), 42);
	assert.deepEqual(
		await browser.evaluate(`[...document.querySelectorAll('[data-pane-tab]')].map(tab=>tab.dataset.paneTab)`),
		["transcript", `side:${HUB_VIEW}`],
	);
}

async function selectModel(started: OpenedPage, model: string) {
	const { browser } = started;
	await visible(started, "[data-composer-footer] [data-composer-figures]");
	await browser.click("[data-providers-model-trigger]");
	await browser.click(`[data-providers-model="${model}"]`);
	await browser.wait(`document.querySelector('[data-providers-name]')?.textContent === ${JSON.stringify(model)}`);
}

async function sendDraft(started: OpenedPage, expected: number) {
	const { browser } = started;
	await attachFile(started);
	await browser.click(PROMPT);
	await browser.enter();
	await browser.wait(`document.querySelectorAll('${FOOT}').length === ${expected}`);
	const replies = await browser.evaluate<string[]>(
		`Array.from(document.querySelectorAll('${ANSWER}'),answer=>answer.innerText)`,
	);
	assert.match(replies.at(-1) ?? "", /The index is ready/);
	// The attachment chip can land before the final full stop. Check the words and the file independently.
	const sent = await browser.evaluate<object>(`(() => {
  const words = [...document.querySelectorAll('[data-transcript-user] p')].at(-1).cloneNode(true);
  const file = words.querySelector('[data-mention-open]');
  const name = file.querySelector('[data-file-chip="name"]').textContent;
  file.remove();
  return {name, text:words.textContent.trim().replace(" .", ".")};
 })()`);
	assert.deepEqual(sent, { name: "LICENSE", text: DRAFT });
	assert.equal(await browser.text(PROMPT), "");
}

it(
	"T188 switching appearance in a live chat keeps its draft, scroll and panes; model, attachment and Enter still work",
	{ skip: BROWSER_SKIP },
	async () => {
		const started = await opened({ ...DESKTOP, width: 1670, height: 470 }, { withChat: true });
		const { browser } = started;
		await chatOn(started);
		await addView(started, HUB_VIEW);
		await visible(started, PANE);
		await browser.type(PROMPT, DRAFT);
		await browser.wait(`document.querySelector('${SCROLLER}').scrollTop > 100`);
		await browser.evaluate(`document.querySelector('${SCROLLER}').scrollTop = 42`);
		await verifyDraft(started);
		for (const mode of ["hub", "off", "all"] as const) {
			await nextAppearance(started, mode);
			await verifyDraft(started);
		}
		await selectModel(started, "faux-thinking");
		await sendDraft(started, 2);
		await nextAppearance(started, "hub");
		await nextAppearance(started, "off");
		await selectModel(started, "faux-1");
		await browser.type(PROMPT, DRAFT);
		await sendDraft(started, 3);
		await assertQuiet(started);
	},
);

async function highContrastTab(started: OpenedPage) {
	const { browser } = started;
	await browser.evaluate(`document.querySelector('[data-coding-splitter]').focus()`);
	await tabKey(started);
	await visible(started, `${TAB} [role="tab"]:focus-visible`);
	const line = await styleOf(
		started,
		TAB,
		["inset", "borderRadius", "borderTopWidth", "borderTopStyle", "borderTopColor"],
		"::before",
	);
	const ring = await styleOf(started, TAB, ["outlineColor", "outlineStyle", "outlineWidth"]);
	assert.equal(line.inset, "0px");
	assert.equal(line.borderRadius, "0px");
	assert.equal(line.borderTopWidth, "1px");
	assert.equal(line.borderTopStyle, "solid");
	assert.notEqual(line.borderTopColor, CLEAR);
	assert.equal(ring.outlineColor, line.borderTopColor);
	assert.equal(ring.outlineStyle, "solid");
	assert.ok(Number.parseFloat(ring.outlineWidth ?? "") > 0);
	return { line, ring };
}

it(
	"T189 reduced motion skips the answer fade and forced colours keep Pi's active line and keyboard focus",
	{ skip: BROWSER_SKIP },
	async () => {
		const started = await opened(DESKTOP, { withChat: true });
		const { browser } = started;
		await browser.call("Emulation.setEmulatedMedia", {
			features: [{ name: "prefers-reduced-motion", value: "reduce" }],
		});
		const { session } = await chatOn(started);
		assert.equal(await browser.evaluate(`matchMedia('(prefers-reduced-motion: reduce)').matches`), true);
		for (const selector of [FOOT, `${FOOT} > div`]) {
			assert.deepEqual(await styleOf(started, selector, ["animationName", "transitionDuration"]), {
				animationName: "none",
				transitionDuration: "0s",
			});
		}
		await pointer(started, ANSWER, "hover");
		await visible(started, QUOTE);
		await browser.click(QUOTE);
		await visible(started, `${PROMPT} [data-chip-kind="quote"]`);
		await browser.call("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "active" }] });
		assert.equal(await browser.evaluate(`matchMedia('(forced-colors: active)').matches`), true);
		const tab = await highContrastTab(started);
		await addView(started, HUB_VIEW);
		await visible(started, PANE);
		await browser.click(`${HUB_TAB} [data-pane-close]`);
		await gone(started, HUB_TAB);
		await browser.click(ENTRY);
		await appearance(started, "off");
		await openSession(started, session);
		await ready(started);
		assert.deepEqual(await highContrastTab(started), tab);
		await assertQuiet(started);
	},
);
