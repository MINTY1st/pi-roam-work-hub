import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, type OpenedPage } from "@earendil-works/pi-roam/v1/testing";
import { appearance, assertQuiet, closed, opened, styleOf } from "./browser-kit.ts";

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
		await assertQuiet(started);
	},
);
