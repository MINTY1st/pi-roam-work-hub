import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { WorkHubRemote } from "../src/own.ts";
import { BRANCH, PULL, TASK, withGate, withReader } from "./browser-chrome-kit.ts";
import {
	appearance,
	assertApart,
	assertFits,
	assertQuiet,
	chatOn,
	closed,
	ENTRY,
	hubOf,
	opened,
	press,
	styleOf,
} from "./browser-kit.ts";

afterEach(closed);

const NAV = 'nav[aria-label="Work Hub views"]';
const SELECTED = [
	'[aria-current="page"]',
	'[data-hub-appearance-option][aria-pressed="true"]',
	'[data-hub-chat-width-option][aria-pressed="true"]',
];

function contrast(ink: string, background: string, overlay = "rgba(0, 0, 0, 0)") {
	const channels = (color: string) => color.match(/[\d.]+/g)?.map(Number) ?? assert.fail(color);
	const brightness = (values: number[]) =>
		[0.2126, 0.7152, 0.0722].reduce((total, weight, index) => {
			const channel = Number(values[index]) / 255;
			return total + weight * (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
		}, 0.05);
	const fill = channels(overlay);
	const alpha = fill[3] ?? 1;
	const surface = brightness(
		channels(background).map((value, index) => (1 - alpha) * value + alpha * Number(fill[index])),
	);
	const text = brightness(channels(ink));
	return Math.max(surface, text) / Math.min(surface, text);
}

async function assertSelected(started: OpenedPage, selector: string) {
	const style = await styleOf(started, selector, ["boxShadow", "backgroundColor", "color"]);
	assert.equal(style.boxShadow, "none", selector);
	const expected = await started.browser.evaluate<string>(`(() => {
		const probe=document.createElement('span');
		document.querySelector('${NAV}').append(probe);
		probe.style.backgroundColor='var(--wh-selected)';
		const selected=getComputedStyle(probe).backgroundColor;
		probe.remove();
		return selected;
	})()`);
	assert.equal(style.backgroundColor, expected);
	const shell = await styleOf(started, NAV, ["backgroundColor"]);
	assert.ok(contrast(style.color ?? "", shell.backgroundColor ?? "", expected) >= 4.5, selector);
}

async function assertRings(started: OpenedPage, forced: boolean) {
	const { browser } = started;
	const count = await browser.evaluate<number>(`(() => {
		const nav = document.querySelector('${NAV}');
		nav.querySelector('a,button').focus();
		return nav.querySelectorAll('a,button').length - 1;
	})()`);
	const shell = await styleOf(started, NAV, ["backgroundColor"]);
	const seen = new Set<string>();
	for (let index = 0; index < count; index++) {
		for (const type of ["keyDown", "keyUp"])
			await browser.call("Input.dispatchKeyEvent", { type, key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
		const target = `${NAV} :focus-visible`;
		const style = await styleOf(started, target, [
			"outlineStyle",
			"outlineWidth",
			"outlineColor",
			"borderTopStyle",
			"borderTopWidth",
		]);
		const selected = await browser.evaluate<boolean>(
			`document.activeElement.matches('[aria-current="page"],[aria-pressed="true"]')`,
		);
		seen.add(selected ? "selected" : "other");
		assert.equal(style.outlineWidth, "2px");
		assert.equal(style.outlineStyle, "solid");
		if (!forced) {
			assert.equal(style.outlineColor, "rgb(75, 86, 184)");
			assert.ok(contrast(style.outlineColor, shell.backgroundColor ?? "") >= 3);
		} else if (selected) {
			assert.equal(style.borderTopStyle, "solid");
			assert.equal(style.borderTopWidth, "1px");
		}
	}
	assert.equal(seen.size, 2);
}

it(
	"T258 selected navigation and choices have readable fills and keyboard rings, including in forced colours",
	{ skip: BROWSER_SKIP },
	async () => {
		const started = await opened(DESKTOP, { appearance: "off" });
		const { browser } = started;
		await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 500, y: 1 });
		for (const selector of SELECTED.slice(0, 2))
			assert.deepEqual(await styleOf(started, `${NAV} ${selector}`, ["backgroundColor", "color", "boxShadow"]), {
				backgroundColor: "oklch(0 0 0 / 0)",
				color: "oklch(0.4815 0.075 231.49)",
				boxShadow: "oklch(0.5688 0.0921 231.49) 0px 0px 0px 1px inset",
			});
		for (const mode of ["all", "hub"] as const) {
			await appearance(started, mode);
			for (const selector of SELECTED.slice(0, mode === "all" ? 3 : 2))
				await assertSelected(started, `${NAV} ${selector}`);
			await assertRings(started, false);
			await browser.call("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "active" }] });
			await assertRings(started, true);
			await browser.call("Emulation.setEmulatedMedia", { features: [] });
		}
		await appearance(started, "all");
		await browser.size(PHONE);
		await browser.click('[data-hub-chat-width-option="wide"]');
		await browser.wait(`document.querySelector('[data-hub-chat-width="wide"]')`);
		await assertApart(started, "[data-hub-appearance-option], [data-hub-chat-width-option]");
		await assertQuiet(started);
	},
);

async function runCommand({ browser }: OpenedPage, name: string) {
	await browser.click("[data-command-menu-button]");
	await browser.type('[data-command-menu] [role="combobox"]', name);
	await browser.wait(`document.querySelector('[data-command-menu]').innerText.includes('Work Hub: ${name}')`);
	await browser.enter();
	await browser.wait(`!document.querySelector('[data-command-menu]')`);
}

async function checkColumn(started: OpenedPage, width: number | "full") {
	const { browser } = started;
	await browser.wait(`document.querySelector('[data-transcript-answer] pre')`);
	await assertFits(started, `chat ${width}`);
	const answer = await browser.box("[data-transcript-answer]");
	const view = await browser.box("[data-transcript]");
	const composer = await browser.box("[data-composer-field]");
	const expected = width === "full" ? view.width - 64 : width;
	assert.ok(Math.abs(answer.width - expected) <= 1, `content ${answer.width}, expected ${expected}`);
	assert.ok(Math.abs(answer.x + answer.width / 2 - view.x - view.width / 2) <= 1, "centred");
	assert.ok(Math.abs(answer.x - composer.x - 16) <= 1, "the field hangs 16px left of the text");
	assert.ok(Math.abs(answer.x + answer.width - composer.x - composer.width + 16) <= 1, "the same hang on the right");
	assert.equal(
		await browser.evaluate(
			`document.querySelector('[data-transcript-scroller]').scrollWidth <= document.querySelector('[data-transcript-scroller]').clientWidth`,
		),
		true,
	);
}

it(
	"T262 the conversation and composer widen together, keeping a live draft and scroll position",
	{ skip: BROWSER_SKIP },
	async () => {
		const started = await opened({ ...DESKTOP, width: 1920, height: 470 }, { withChat: true });
		const { browser } = started;
		await chatOn(started);
		await browser.type("[data-message]", "A draft for later");
		await browser.wait(`document.querySelector('[data-transcript-scroller]').scrollTop > 100`);
		await browser.evaluate(`document.querySelector('[data-transcript-scroller]').scrollTop = 42`);
		for (const width of [736, 1152, "full"] as const) {
			if (width !== 736) await runCommand(started, "Switch chat width");
			await checkColumn(started, width);
			assert.equal(await browser.text("[data-message]"), "A draft for later");
			assert.equal(await browser.evaluate(`document.querySelector('[data-transcript-scroller]').scrollTop`), 42);
		}
		await browser.reload();
		await checkColumn(started, "full");
		await runCommand(started, "Switch appearance");
		await runCommand(started, "Switch appearance");
		// The host's 832px column includes both 32px gutters.
		await checkColumn(started, 832 - 64);
		await assertQuiet(started);
	},
);

const GROUP = "[data-hub-rail-runs]";
const ROW = "[data-hub-rail-run]";

it("T259 the rail tracks a real gate from branch to PR and checks through completion", { skip: BROWSER_SKIP }, () =>
	withGate(async ({ started, runId, publish, assertApproved }) => {
		const { browser } = started;
		await browser.wait(`document.querySelector('${ROW}')?.textContent.includes('Awaiting approval')`);
		assert.match(await browser.text(GROUP), /Work Hub/);
		assert.ok((await browser.text(ROW)).includes(TASK));
		assert.ok((await browser.text(ROW)).includes(BRANCH));
		assert.doesNotMatch(await browser.text(ROW), /PR Open|CI 1\/1/);
		assert.deepEqual(
			await browser.evaluate(
				`[...document.querySelectorAll('[data-coding-section]')].map(section => section.dataset.codingSection).filter(name => /pinned-section|rail-runs|places/.test(name))`,
			),
			["pi.coding.pinned-section", "minty.work-hub.rail-runs", "pi.coding.places"],
		);
		await browser.evaluate(`document.querySelector('${GROUP}').dataset.live = 'yes'`);
		await publish();
		await browser.wait(`document.querySelector('${ROW}')?.textContent.includes('CI 1/1')`);
		assert.match(await browser.text(ROW), /PR Open/);
		assert.equal(await browser.evaluate(`document.querySelector('${GROUP}').dataset.live`), "yes");
		await browser.evaluate(
			`document.querySelector('[data-coding-sidebar]').style.setProperty('--rail-width', '240px')`,
		);
		await browser.settled("[data-coding-sidebar]");
		assert.equal((await browser.box("[data-coding-sidebar]")).width, 240);
		assert.equal(
			await browser.evaluate(
				`[...document.querySelectorAll('${GROUP}, ${ROW}, [data-coding-rail]')].every(element => element.scrollWidth <= element.clientWidth + 1)`,
			),
			true,
		);
		await browser.click(`${ROW} a[title]`);
		await browser.wait(`document.querySelector('[data-hub-run="${runId}"]')`);
		assert.ok((await browser.evaluate<string>("location.pathname")).includes(runId));
		await press(started, "Approve & continue");
		await assertApproved();
		await press(started, "Back to chat");
		await browser.wait(
			`document.querySelector('[data-coding-rail] ${ENTRY}') && !document.querySelector('${GROUP}')`,
		);
	}),
);

const FACTS = "[data-hub-run-facts]";

async function checkStrip(started: OpenedPage, place: string) {
	const { browser } = started;
	const strip = `${place} ${FACTS}`;
	await browser.wait(`document.querySelector('${strip} [data-hub-fact="ci"]')`);
	assert.equal(
		await browser.evaluate(`document.querySelector('${strip} + form button[type="submit"]')?.textContent.trim()`),
		"Approve & continue",
	);
	assert.ok((await browser.text(strip)).includes(BRANCH));
	assert.deepEqual(
		await browser.evaluate(
			`[...document.querySelectorAll('${strip} a')].map(link => [link.href, link.target, link.rel])`,
		),
		[PULL, `${PULL}/files`, `${PULL}/checks`].map((link) => [link, "_blank", "noopener noreferrer"]),
	);
	await assertFits(started, place);
	assert.equal(
		await browser.evaluate(`(() => {
		const strip = document.querySelector('${strip}');
		const bounds=strip.getBoundingClientRect();
		return bounds.left>=0 && bounds.right<=innerWidth+1 && strip.scrollWidth<=strip.clientWidth+1;
	})()`),
		true,
		place,
	);
}

async function copyBranch({ browser, origin }: OpenedPage) {
	// Only this disposable browser context at the local test server may read the clipboard.
	const details = await browser.call("Target.getTargetInfo");
	assert.ok(details && typeof details === "object" && "targetInfo" in details);
	const { targetInfo } = details;
	assert.ok(targetInfo && typeof targetInfo === "object" && "browserContextId" in targetInfo);
	await browser.call("Browser.grantPermissions", {
		permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"],
		origin,
		browserContextId: targetInfo.browserContextId,
	});
	await browser.click(`${FACTS} [aria-label="Copy branch name"]`);
	await browser.wait(`document.querySelector('${FACTS} [data-copy-state="copied"]')`);
	assert.equal(
		await browser.evaluate(`navigator.clipboard.readText().then(value => value === ${JSON.stringify(BRANCH)})`),
		true,
	);
}

it(
	"T263 the same gate offers copy, diff and checks in the hub and Inbox, with just one approval",
	{ skip: BROWSER_SKIP },
	() =>
		withGate(async ({ started, runId, publish, assertApproved }) => {
			const { browser } = started;
			await publish();
			await browser.click(`${ROW} a[title]`);
			const card = `[data-hub-run="${runId}"]`;
			await checkStrip(started, card);
			await copyBranch(started);
			await browser.size(PHONE);
			await browser.settled(FACTS);
			await checkStrip(started, card);
			await browser.size(DESKTOP);
			await started.open("/-/~inbox?app=pi.coding.app");
			await browser.click("[data-coding-inbox-row]");
			await checkStrip(started, "[data-hub-gate-request]");
			await press(started, "Approve & continue");
			await assertApproved();
			await browser.wait(`!document.querySelector('[data-hub-gate-request="open"]')`);
		}),
);

// Count matching outgoing frames without retaining the wire contents.
const COUNT_HUB = `
window.hubFrames=0;
const send=WebSocket.prototype.send;
WebSocket.prototype.send=function(data) {
	const frame=typeof data === 'string' ? data : new TextDecoder().decode(data);
	if(frame.includes(${JSON.stringify(WorkHubRemote.name)})) window.hubFrames++;
	return send.call(this, data);
};`;

it("T261 a reader has no hub entry, rail, stored preferences or hub subscription", { skip: BROWSER_SKIP }, () =>
	withGate(async ({ started }) => {
		const { browser, origin } = started;
		await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: COUNT_HUB });
		await browser.reload();
		await browser.wait(`document.querySelector('${GROUP}')`);
		assert.equal(
			await browser.evaluate("window.hubFrames > 0"),
			true,
			"the observer sees the owner's hub subscription",
		);
		const hubUrl = await browser.evaluate<string>(`document.querySelector('${ENTRY}').href`);
		await withReader(started, async (reader) => {
			await reader.call("Page.addScriptToEvaluateOnNewDocument", { source: COUNT_HUB });
			for (const url of [`${origin}/-?app=pi.coding.app`, hubUrl]) {
				await reader.open(url);
				await reader.wait(
					url === hubUrl
						? `document.body.innerText.includes('Not available')`
						: `document.querySelector('[data-coding-rail]')`,
				);
				assert.equal(
					await reader.evaluate(
						`document.querySelectorAll('${GROUP}, ${ENTRY}, [data-hub-chat-width], [data-hub-view]').length`,
					),
					0,
				);
				assert.deepEqual(
					await reader.evaluate(
						`[...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter(name=>/minty\\.work-hub\\.(chat-width|board-view|board-display)/.test(name))`,
					),
					[],
				);
				assert.equal(await reader.evaluate("window.hubFrames"), 0);
			}
		});
	}),
);

const SESSION_ROW = ':is([data-coding-item],[data-coding-pinned-item]):has([data-coding-row][aria-current="page"])';

async function rowEnds({ browser }: OpenedPage) {
	await browser.wait(`document.querySelector('${SESSION_ROW} [data-coding-session-time]')`);
	await browser.evaluate(`(() => {
		const row=document.querySelector('${SESSION_ROW}');
		const position=element=>{
			const line=row.getBoundingClientRect();
			const box=element.getBoundingClientRect();
			return [line.right-box.right,box.top+box.height/2-line.top-line.height/2];
		};
		window.rowEnds={ time:position(row.querySelector('[data-coding-session-time]')) };
		const observer=new MutationObserver(()=>{
			const mark=row.querySelector('[data-coding-status] [data-session-mark]');
			if(!mark) return;
			window.rowEnds.mark=position(mark);
			observer.disconnect();
		});
		observer.observe(row,{childList:true,subtree:true});
	})()`);
	const replies = await browser.evaluate<number>(`document.querySelectorAll('[data-transcript-answer]').length`);
	await browser.type("[data-message]", "Run a check");
	await browser.click("[data-composer-send]");
	await browser.wait(
		`document.querySelectorAll('[data-transcript-answer]').length > ${replies} && !document.querySelector('${SESSION_ROW} [data-session-mark]')`,
	);
	const ends = await browser.evaluate<{ time: [number, number]; mark?: [number, number] }>("window.rowEnds");
	assert.ok(ends.mark, JSON.stringify(ends));
	// The skin changes the time's type size. Its centre can fall on a half-pixel.
	assert.ok(Math.abs(ends.time[1]) <= 0.5 && Math.abs(ends.mark[1]) <= 0.5, JSON.stringify(ends));
	return { timeInset: ends.time[0], markInset: ends.mark[0] };
}

async function rowAction({ browser }: OpenedPage, action: string) {
	const box = await browser.box(`${SESSION_ROW} [data-coding-row-name]`);
	await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: box.x + 3, y: box.y + box.height / 2 });
	await browser.click(`${SESSION_ROW} [data-coding-more]`);
	await browser.click(`[data-coding-menu] [data-coding-action="pi.coding.${action}"]`);
	await browser.wait(`!document.querySelector('[data-coding-menu]')`);
}

it(
	"T260 a live rail group leaves New, session marks, menus and the phone rail to the host",
	{ skip: BROWSER_SKIP },
	async () => {
		const started = await opened(DESKTOP, { withChat: true, appearance: "off" });
		const { browser } = started;
		await chatOn(started);
		const baseline = await rowEnds(started);
		const hub = await hubOf(started);
		const { projectId } = await hub.createProject({ title: "Search" }, context);
		await hub.createDevflow({ projectId, title: TASK }, context);
		await browser.wait(`document.querySelector('${GROUP}')`);
		assert.deepEqual(await rowEnds(started), baseline);
		await runCommand(started, "Switch appearance");
		assert.deepEqual(await rowEnds(started), baseline);
		await browser.click("[data-coding-new]");
		await browser.type("[data-coding-start] [data-message]", "New note");
		await browser.click("[data-composer-send]");
		await browser.wait(
			`document.querySelectorAll('[data-coding-session-time]').length >= 2 && document.querySelector('[data-transcript-answer]')`,
		);
		await rowAction(started, "pin");
		await browser.wait(`document.querySelector('[data-coding-pinned] ${SESSION_ROW}')`);
		await rowAction(started, "unpin");
		await browser.wait(`document.querySelector('[data-coding-places] ${SESSION_ROW}')`);
		await rowAction(started, "rename");
		await browser.wait(`document.activeElement.matches('[data-coding-rename]')`);
		await browser.call("Input.insertText", { text: "Renamed note" });
		await browser.enter();
		await browser.wait(
			`document.querySelector('${SESSION_ROW} [data-coding-row-name]')?.textContent==='Renamed note'`,
		);
		assert.ok(
			await browser.evaluate(
				`document.querySelector('[data-coding-rail] ${ENTRY}') && !!document.querySelector('[data-coding-rail] [data-command-menu-button]')`,
			),
		);
		await browser.click("[data-coding-rail-collapse]");
		await browser.wait(`document.querySelector('[data-coding-compact-top] [data-coding-new]')`);
		await browser.size(PHONE);
		await browser.click("[data-coding-rail-open]");
		await browser.settled("[data-coding-rail]");
		assert.ok((await browser.text(GROUP)).includes(TASK));
		await browser.escape();
		await browser.wait(`!document.querySelector('[data-coding-rail]')?.checkVisibility()`);
		await assertQuiet(started);
	},
);
