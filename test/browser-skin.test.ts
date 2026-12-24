// Real Pi Roam preferences, the chrome shared with other plugins, and matched screenshots of the same material.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, owner } from "@earendil-works/pi-roam/v1/testing";
import { assertQuiet, chatOn, closed, ENTRY, opened, openSession, press, styleOf } from "./browser-kit.ts";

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
