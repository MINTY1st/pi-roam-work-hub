// Real Pi Roam preferences, the chrome shared with other plugins, and matched screenshots of the same material.
import assert from "node:assert/strict";
import { appendFile, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, owner, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import {
	appearance,
	assertQuiet,
	attachFile,
	chatOn,
	closed,
	ENTRY,
	opened,
	openSession,
	press,
	shot,
	styleOf,
} from "./browser-kit.ts";

afterEach(closed);

const palette = {
	light: {
		shell: "rgb(244, 245, 247)",
		canvas: "rgb(251, 251, 251)",
		raised: "rgb(255, 255, 255)",
		selected: "rgba(0, 0, 0, 0.07)",
		card: "rgb(238, 239, 241)",
	},
	dark: {
		shell: "rgb(10, 11, 13)",
		canvas: "rgb(17, 18, 21)",
		raised: "rgb(22, 23, 26)",
		selected: "rgba(255, 255, 255, 0.08)",
		card: "rgb(28, 31, 34)",
	},
};

function brightness(value: string) {
	const parts = value.match(/\d+/g);
	assert.equal(parts?.length, 3, value);
	const linear = (index: number) => {
		const channel = Number(parts?.[index]) / 255;
		return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
	};
	return 0.05 + 0.2126 * linear(0) + 0.7152 * linear(1) + 0.0722 * linear(2);
}

const waitVisible = ({ browser }: OpenedPage, selector: string) =>
	browser.wait(`document.querySelector(${JSON.stringify(selector)})?.checkVisibility()`);

async function surface(started: OpenedPage, selector: string, expected: string, text = selector) {
	const background = await styleOf(started, selector, ["backgroundColor"]);
	assert.equal(background.backgroundColor, expected, selector);
	const words = await styleOf(started, text, ["color"]);
	const first = brightness(words.color ?? "");
	const second = brightness(expected);
	assert.ok(Math.max(first, second) / Math.min(first, second) >= 4.5, `${text} on ${selector}`);
}

const CARD = "[data-hub-task]";
const DRAWER = '[data-hub-drawer="task"]';
const FOOT = "[data-transcript-answer-foot]";
const TITLE = `${CARD} button[aria-haspopup="dialog"]`;
async function schemeColors(started: OpenedPage, scheme: keyof typeof palette) {
	const { browser } = started;
	const colors = palette[scheme];
	await waitVisible(started, FOOT);
	await surface(started, "[data-coding-sidebar]", colors.shell, "[data-coding-row]");
	await surface(started, "body", colors.canvas, "[data-transcript-answer] p");
	await surface(started, "[data-composer-field]", colors.raised, "[data-message]");
	const selected = await styleOf(started, "[data-pane-tab][data-active]", ["backgroundColor"], "::before");
	assert.equal(selected.backgroundColor, colors.selected);
	await browser.click(ENTRY);
	await waitVisible(started, CARD);
	await surface(started, CARD, colors.card, TITLE);
	await browser.click(TITLE);
	await browser.settled(DRAWER);
	await surface(started, DRAWER, colors.raised, `${DRAWER} h2`);
}

it("T180 Pi's saved preference takes precedence over both system schemes", { skip: BROWSER_SKIP }, async () => {
	const started = await opened(DESKTOP, { withChat: true });
	const { browser, server } = started;
	const { session } = await chatOn(started);
	await browser.click(ENTRY);
	await press(started, "Load sample project");
	await waitVisible(started, CARD);
	const client = await server.client(await owner(server, context), context);
	const preference = client.hold(MyPreferences, { key: "pi.chrome.theme" }, context);
	for (const system of ["light", "dark"] as const) {
		await browser.colorScheme(system);
		for (const value of ["system", "light", "dark"] as const) {
			await preference.set({ version: 1, value }, context);
			await browser.wait(`(document.documentElement.dataset.colorScheme ?? "system") === ${JSON.stringify(value)}`);
			await openSession(started, session);
			await schemeColors(started, value === "system" ? system : value);
		}
	}
	await assertQuiet(started);
});

const SCENES = ["chat", "rail", "tabs", "composer", "board", "projects", "inbox", "side", "drawer"] as const;
type Scene = (typeof SCENES)[number];
type Capture = (scene: Scene) => Promise<void>;

async function hubScenes(started: OpenedPage, capture: Capture, phone: boolean) {
	const { browser } = started;
	await waitVisible(started, CARD);
	await browser.evaluate(`document.querySelector('nav[aria-label="Work Hub views"]').scrollLeft=0`);
	await capture("board");
	if (phone) await press(started, "In progress (1)");
	await press(started, "Index notes as they change");
	await browser.settled(DRAWER);
	await capture("drawer");
	await press(started, "Close");
	await browser.wait(`!document.querySelector('${DRAWER}')`);
	await press(started, "Projects");
	await waitVisible(started, "[data-hub-project]");
	await capture("projects");
	await press(started, "Approvals");
	await waitVisible(started, "[data-hub-run]");
	await capture("inbox");
}

async function chatScenes(started: OpenedPage, capture: Capture, phone: boolean) {
	const { browser } = started;
	await waitVisible(started, FOOT);
	await capture("chat");
	if (phone) {
		await browser.click("[data-coding-rail-open]");
		await browser.settled("[data-coding-drawer]");
	} else {
		const row = await browser.box('[data-coding-row][aria-current="page"]');
		await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: row.x + 12, y: row.y + 10 });
	}
	await capture("rail");
	if (phone) {
		await browser.escape();
		await browser.wait(`!document.querySelector('[data-coding-drawer]')`);
	}
	await browser.type("[data-message]", "Review the index plan and the test results.");
	await capture("composer");
	await browser.call("Input.dispatchKeyEvent", {
		type: "keyDown",
		key: "Backspace",
		commands: ["selectAll", "deleteBackward"],
	});
	await browser.wait(`!document.querySelector('[data-message]').textContent.trim()`);
	await browser.click('[aria-label="Add a view"]');
	const workHub = '[data-coding-add-item="minty.work-hub.side-pane"]';
	await waitVisible(started, workHub);
	await capture("tabs");
	await browser.click(workHub);
	await browser.settled("[data-hub-side-pane]");
	await waitVisible(started, `[data-hub-side-pane] ${CARD}`);
	await capture("side");
	await browser.click(
		phone
			? '[data-coding-chip-close="side:minty.work-hub.side-pane"]'
			: '[data-pane-close="side:minty.work-hub.side-pane"]',
	);
	await browser.wait(`!document.querySelector("[data-hub-side-pane]")`);
}

async function pairedFiles(suffix: string) {
	for (const scene of SCENES) {
		const pair = await Promise.all(
			["before", "after"].map(async (when) => {
				const image = await readFile(join(SHOTS, `work-hub-skin-${when}-${suffix}-${scene}.png`));
				assert.equal(image.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
				return image;
			}),
		);
		const [before, after] = pair;
		assert.ok(before && after && !before.equals(after), `${scene} at ${suffix}`);
	}
}

for (const [width, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const)
	for (const scheme of ["light", "dark"] as const) {
		const suffix = `${scheme}-${width}`;
		it(`T190 matched Before/After screenshots of all nine surfaces (${suffix})`, { skip: BROWSER_SKIP }, async () => {
			const started = await opened(viewport, { withChat: true });
			const { browser } = started;
			await browser.colorScheme(scheme);
			const { session } = await chatOn(started);
			for (const mode of ["off", "all"] as const) {
				const when = mode === "off" ? "before" : "after";
				const capture: Capture = (scene) => shot(started, `skin-${when}-${suffix}-${scene}`);
				await browser.click(ENTRY);
				await appearance(started, mode);
				if (mode === "off") await press(started, "Load sample project");
				await hubScenes(started, capture, viewport.phone);
				await openSession(started, session);
				await chatScenes(started, capture, viewport.phone);
			}
			await pairedFiles(suffix);
			await assertQuiet(started);
		});
	}

const otherChrome = `
import {defineFacet} from "@earendil-works/pi-roam/v1";
import {pageHold} from "@earendil-works/pi-roam/v1/web";
import {TitleBarItem} from "@earendil-works/pi-roam/v1/web/chrome";
import {useState} from "react";
function Control({name}) {
 const [uses,record]=useState(0);
 return <button data-extra={name} onClick={()=>record(uses+1)}>{name} workspace status — {uses} checks</button>;
}
function Items(){ return <>
 <TitleBarItem id="test.shelf.usage"><Control name="Usage"/></TitleBarItem>
 <TitleBarItem><Control name="Budget"/></TitleBarItem>
</>; }
export default defineFacet((host,self)=>pageHold(self,Items));`;

async function titlePlugin() {
	const folder = await mkdtemp(join(tmpdir(), "work-hub-shelf-"));
	await mkdir(join(folder, "src"));
	const manifest = {
		name: "test.shelf",
		version: "1.0.0",
		title: "Shelf",
		description: "Two independent chrome items.",
	};
	await writeFile(join(folder, "plugin.json"), JSON.stringify(manifest));
	await writeFile(join(folder, "package.json"), JSON.stringify({ name: "shelf", type: "module", version: "1.0.0" }));
	await writeFile(join(folder, "src/web.tsx"), otherChrome);
	return folder;
}

const wide = { ...DESKTOP, width: 3600 };
const account = "[data-title-bar] [data-account]";
const pluginsLink = "[data-plugins-link]";
const budget = '[data-extra="Budget"]';

async function checkTitle(started: OpenedPage) {
	const { browser } = started;
	await waitVisible(started, account);
	await waitVisible(started, pluginsLink);
	await waitVisible(started, budget);
	assert.equal(await browser.evaluate(`document.querySelectorAll('[data-title-bar] ${ENTRY}').length`), 1);
	// The host's connection output is an aria-live status, not a button.
	assert.equal(
		await browser.evaluate(
			`document.querySelectorAll('[data-title-bar] output[aria-live]:not([data-plugins-chip])').length`,
		),
		1,
	);
	for (const name of ["Budget", "Usage"]) {
		const control = `[data-extra="${name}"]`;
		await browser.click(control);
		assert.equal(await browser.text(control), `${name} workspace status — 1 checks`);
	}
	await browser.click(account);
	await waitVisible(started, '[role="dialog"]');
	await browser.escape();
	await browser.wait(`!document.querySelector('[role="dialog"]')`);
	await waitVisible(started, '[data-title-row="up"]');
	await browser.size({ ...DESKTOP, width: 900 });
	await waitVisible(started, '[data-title-row="down"]');
	if (await browser.evaluate(`getComputedStyle(document.documentElement).getPropertyValue("--wh-shell") !== ""`)) {
		assert.equal(
			(await styleOf(started, "[data-title-bar]", ["backgroundColor"])).backgroundColor,
			palette.light.shell,
		);
	}
	await browser.size(PHONE);
	await waitVisible(started, "[data-title-bar-more]");
	await browser.click("[data-title-bar-more]");
	await waitVisible(started, `[data-title-bar-panel] ${budget}`);
	await browser.click(budget);
	await browser.wait(`!document.querySelector('[data-title-bar-panel]')`);
	await browser.size(wide);
	await waitVisible(started, '[data-title-row="up"]');
	assert.match(await browser.text(budget), /2 checks/);
}

it(
	"T186 a split with a long file tab leaves both kinds of title items, statuses and folding intact",
	{ skip: BROWSER_SKIP },
	async () => {
		const extraPlugin = await titlePlugin();
		const started = await opened(wide, { withChat: true, extraPlugin });
		const { browser } = started;
		await chatOn(started);
		const name = "File for a full year of detailed search performance observations with notes and measurements.txt";
		const file = join(started.server.home, name);
		await writeFile(file, "A sample report.");
		await attachFile(started, file);
		await browser.click("[data-composer-send]");
		await browser.wait(`document.body.innerText.includes('The index is ready.')`);
		await browser.click('[data-transcript-user] [data-file-chip="name"]');
		await waitVisible(started, "[data-pane-pending]");
		assert.ok((await browser.text("[data-pane-pending]")).includes(name));
		assert.equal(await browser.evaluate(`document.querySelectorAll('[data-pane-group]').length`), 2);
		// A change in the disposable neighbouring plugin makes the host's Plugins link appear.
		await appendFile(join(extraPlugin, "src/web.tsx"), "\n// changed\n");
		const fileView = await browser.evaluate<string>(`location.pathname+location.search`);
		await checkTitle(started);
		await browser.click(`[data-title-bar] ${ENTRY}`);
		await appearance(started, "off");
		await started.open(fileView);
		await waitVisible(started, '[data-pane-tab^="side:pi.files.file/"]');
		await checkTitle(started);
		await browser.click(pluginsLink);
		await browser.wait(`location.href.includes("pi.chrome.plugins")`);
		await assertQuiet(started);
	},
);

it(
	"T191 the existing owner flow runs under the default skin, including a real reconnect",
	{ skip: BROWSER_SKIP },
	async () => {
		const started = await opened(DESKTOP);
		const { browser } = started;
		await browser.click(ENTRY);
		await press(started, "Load sample project");
		await waitVisible(started, CARD);
		const before = await browser.evaluate<number>("testSockets.length");
		await browser.evaluate(`(() => {
  window.lostSkin = false;
  const root = document.documentElement;
  new MutationObserver(() => {
   if (!getComputedStyle(root).getPropertyValue("--wh-canvas")) window.lostSkin = true;
  }).observe(root, {attributes: true, attributeFilter: ["class"]});
  testSockets.forEach(socket => socket.close());
 })()`);
		await browser.wait(`testSockets.length > ${before} && testSockets.at(-1).readyState === WebSocket.OPEN`);
		await waitVisible(started, CARD);
		await browser.evaluate(`document.addEventListener("pointerdown",event=>{
   const drawer = event.target.closest('[data-hub-drawer]');
   if (drawer) window.movingOnPress = drawer.getAnimations().some(effect=>effect.transitionProperty === 'transform');
  }, {capture:true})`);
		await press(started, "Index notes as they change");
		await press(started, "Edit Index notes as they change");
		assert.equal(
			await browser.evaluate(`window.movingOnPress`),
			false,
			"the drawer has finished sliding before the press",
		);
		await waitVisible(started, `${DRAWER} form`);
		await press(started, "Cancel");
		await browser.settled(DRAWER);
		assert.equal(await browser.evaluate(`document.querySelector('${DRAWER}').dataset.hubSkin`), "all");
		await browser.escape();
		await browser.wait(`!document.querySelector('${DRAWER}')`);
		await press(started, "Approvals");
		await waitVisible(started, "[data-hub-run]");
		assert.equal(await browser.evaluate(`window.lostSkin`), false);
		await assertQuiet(started);
	},
);
