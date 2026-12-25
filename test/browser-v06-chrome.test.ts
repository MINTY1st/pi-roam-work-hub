// What is chosen, how wide a chat is, the coding rail's runs and the facts before a gate, in Chromium on a real server.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, type OpenedPage } from "@earendil-works/pi-roam/v1/testing";
import {
	appearance,
	assertQuiet,
	closed,
	ENTRY,
	has,
	holdsFocus,
	opened,
	press,
	pressKey,
	shot,
	styleOf,
} from "./browser-kit.ts";

afterEach(closed);

const WIDE = { ...DESKTOP, width: 1280, height: 800 };
const NAV = 'nav[aria-label="Work Hub views"]';
const CURRENT = `${NAV} a[aria-current="page"]`;
const option = (mode: string) => `[data-hub-appearance-option="${mode}"]`;
const widthOption = (width: string) => `[data-hub-chat-width-option="${width}"]`;

type Seen = { readonly words: number; readonly ring: number };

/** The contrast, as painted, of an element's words with its own ground, and of its outline with the ground around it. */
const contrastOf = ({ browser }: OpenedPage, selector: string) =>
	browser.evaluate<Seen>(`(() => {
		const brush = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
		const light = (colours) => {
			brush.clearRect(0, 0, 1, 1);
			for (const colour of colours) { brush.fillStyle = colour; brush.fillRect(0, 0, 1, 1); }
			const [red, green, blue] = [...brush.getImageData(0, 0, 1, 1).data].map((part) => {
				const share = part / 255;
				return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
			});
			return 0.05 + 0.2126 * red + 0.7152 * green + 0.0722 * blue;
		};
		const contrast = (one, other) => Math.max(one, other) / Math.min(one, other);
		const element = document.querySelector(${JSON.stringify(selector)});
		const grounds = [];
		for (let at = element; at; at = at.parentElement) grounds.unshift(getComputedStyle(at).backgroundColor);
		const { color, outlineColor } = getComputedStyle(element);
		const around = grounds.slice(0, -1);
		return {
			words: contrast(light(grounds), light([...grounds, color])),
			ring: contrast(light(around), light([...around, outlineColor])),
		};
	})()`);

/** Moves the pointer off every control, and waits for the colours to come to rest. */
async function atRest({ browser }: OpenedPage): Promise<void> {
	await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1200, y: 780 });
	await browser.wait(`document.getAnimations().every((one) => one.playState !== "running")`);
}

const CHOSEN_FILL = { light: "rgba(0, 0, 0, 0.07)", dark: "rgba(255, 255, 255, 0.08)" } as const;

/** What is chosen is a fill without a line, and its words are read well. */
async function assertChosen(started: OpenedPage, selector: string, scheme: keyof typeof CHOSEN_FILL): Promise<void> {
	assert.deepEqual(
		await styleOf(started, selector, ["boxShadow", "backgroundColor"]),
		{ boxShadow: "none", backgroundColor: CHOSEN_FILL[scheme] },
		`${selector} (${scheme})`,
	);
	const { words } = await contrastOf(started, selector);
	assert.ok(words >= 4.5, `${selector} (${scheme}): ${words}`);
}

/** Steps with Tab from the first view's link through `stops`, each with the same ring. */
async function assertRings(started: OpenedPage, stops: readonly string[]): Promise<void> {
	await started.browser.evaluate(`document.querySelector('${NAV} > a').focus()`);
	for (const stop of stops) {
		await pressKey(started, "Tab");
		await holdsFocus(started, stop);
		await atRest(started);
		assert.deepEqual(
			await styleOf(started, stop, ["outlineStyle", "outlineWidth"]),
			{ outlineStyle: "solid", outlineWidth: "2px" },
			stop,
		);
		const { ring } = await contrastOf(started, stop);
		assert.ok(ring >= 3, `${stop}: ${ring}`);
	}
}

const LINKS = [1, 2, 3].map((place) => `${NAV} > div > a:nth-child(${place})`);
const MODES = ["all", "hub", "off"].map(option);
const WIDTHS = ["standard", "wide", "full"].map(widthOption);
/** As v0.5.0 draws them with the skin off, read from its own page. */
const STANDARD = {
	backgroundColor: "oklch(0 0 0 / 0)",
	color: "oklch(0.4815 0.075 231.49)",
	borderTopWidth: "0px",
	outlineStyle: "none",
};
const LINE = "oklch(0.5688 0.0921 231.49) 0px 0px 0px 1px inset";

it(
	"T258 what is chosen is a fill, with a ring by keyboard, and as before when off",
	{ skip: BROWSER_SKIP },
	async () => {
		const started = await opened(WIDE);
		const { browser } = started;
		await browser.click(ENTRY);
		await press(started, "Board");
		for (const mode of ["all", "hub"] as const) {
			await appearance(started, mode);
			const widths = mode === "all" ? WIDTHS : [];
			const chosen = [CURRENT, option(mode), ...(mode === "all" ? [widthOption("standard")] : [])];
			for (const scheme of ["light", "dark"] as const) {
				await browser.colorScheme(scheme);
				await atRest(started);
				for (const selector of chosen) await assertChosen(started, selector, scheme);
				await assertRings(started, [...LINKS, ...MODES, ...widths]);
				await shot(started, `v06-chosen-${mode}-${scheme}`);
			}
			await browser.call("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "active" }] });
			for (const selector of chosen) {
				const line = await styleOf(started, selector, ["borderTopStyle", "borderTopWidth"]);
				assert.deepEqual(line, { borderTopStyle: "solid", borderTopWidth: "1px" }, selector);
			}
			await assertRings(started, [...LINKS, ...MODES, ...widths]);
			await browser.call("Emulation.setEmulatedMedia", { features: [] });
			await browser.colorScheme("light");
		}
		await appearance(started, "off");
		await atRest(started);
		await browser.evaluate(`document.activeElement?.blur()`);
		const read = ["boxShadow", ...Object.keys(STANDARD), "fontWeight"];
		for (const [selector, boxShadow, fontWeight] of [
			[CURRENT, LINE, "400"],
			[`${NAV} a:not([aria-current])`, "none", "400"],
			[option("off"), LINE, "500"],
			[option("all"), "none", "500"],
		] as const)
			assert.deepEqual(await styleOf(started, selector, read), { boxShadow, ...STANDARD, fontWeight }, selector);
		await has(started, option("off"));
		assert.equal(await browser.evaluate(`document.querySelector("[data-hub-chat-width]")`), null);
		await assertQuiet(started);
	},
);
