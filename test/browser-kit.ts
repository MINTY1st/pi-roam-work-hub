// The hub in Chromium on a real server, for the browser tests: opening it, finding one's way, and what must hold there.
import assert from "node:assert/strict";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, type SessionId, sessionOf, until } from "@earendil-works/pi-roam/v1";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	type OpenedPage,
	openPage,
	owner,
	SHOTS,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
	type Viewport,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { WorkHubRemote } from "../src/own.ts";
import type { AppearanceMode } from "../src/web/appearance.tsx";
import { pluginCopy, providerPlugin, quicken } from "./plugin-copy.ts";

/** Keeps the page's sockets, so a test can cut them. */
const KEEP_SOCKETS = `
	window.testSockets = [];
	window.WebSocket = class extends WebSocket {
		constructor(...given) { super(...given); window.testSockets.push(this); }
	};
`;

export const ENTRY = 'a[aria-label^="Work Hub"]';
let plugins: string[] = [];
let page: OpenedPage | undefined;

/** Closes the page and removes its plugin: for a test file's `afterEach`. */
export async function closed(): Promise<void> {
	await page?.close(context);
	page = undefined;
	for (const plugin of plugins) await rm(plugin, { recursive: true, force: true });
	plugins = [];
}

/** The server's owner, renamed from this computer's account: a screenshot may be published. */
const namedOwner: typeof owner = async (server, given) => {
	const { person } = await owner(server, given);
	await (await thingsStore(server.host, given)).renamePerson({ person, name: "Owner" }, given);
	return owner(server, given);
};

type OpenOptions = {
	readonly withProvider?: boolean;
	readonly isQuick?: boolean;
	readonly withChat?: boolean;
	readonly appearance?: AppearanceMode;
};

/**
 * Opens the chat, with the hub installed and, when asked, a provider that executes its managed runs, which `isQuick`
 * has it asked at once instead of at the hub's own pace.
 */
export async function opened(viewport: Viewport, options: OpenOptions = {}): Promise<OpenedPage> {
	const { withProvider, isQuick, withChat } = options;
	const hub = await pluginCopy();
	plugins = [hub];
	if (isQuick) await quicken(hub);
	if (withProvider) plugins.push(await providerPlugin(hub));
	const installed = withChat ? [...plugins, TEST_MODEL_PROVIDER] : plugins;
	const started = await openPage({ plugins: installed, as: namedOwner, viewport }, context);
	page = started;
	await started.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: KEEP_SOCKETS });
	await started.open("/");
	await started.browser.wait(`document.querySelector('${ENTRY}')`);
	if (options.appearance) {
		await started.browser.click(ENTRY);
		await appearance(started, options.appearance);
	}
	return started;
}

/** What the provider was asked, in order. */
export async function providerCalls(): Promise<string[]> {
	const [, provider = assert.fail("no provider")] = plugins;
	return (await readFile(join(provider, "calls"), "utf8")).trim().split("\n");
}

/** A session of the owner's, made as the page's own "New session" does. */
export async function sessionOn({ server, as }: OpenedPage, name: string, provider?: ProviderId): Promise<SessionId> {
	return server.host.root(async (within) => {
		const things = await within.get(Things, {});
		const { workspace } = await makeWorkspace(
			things,
			SessionWorkspace,
			{
				workspace: await things.pi({}, within),
				name,
				input: {
					model: provider ? { provider, model: ids.model("faux-1"), thinking: "off" } : null,
					location: null,
				},
				by: { kind: "person", person: as.person },
			},
			within,
		);
		return sessionOf(workspace);
	}, context);
}

/** Opens the session's chat in the coding app. */
export async function openSession(started: OpenedPage, session: SessionId): Promise<void> {
	const pi = await started.server.host.root(async (within) => (await within.get(Things, {})).pi({}, within), context);
	await started.open(`/w/${pi}/${session}?app=pi.coding.app`);
}

/** The hub as another page of the same owner holds it. */
export async function hubOf({ server }: OpenedPage) {
	const client = await server.client(await owner(server, context), context);
	const hub = client.hold(WorkHubRemote, {}, context);
	await until(hub.snapshot, ({ version }) => version === 1, within("the hub", context));
	return hub;
}
export type Hub = Awaited<ReturnType<typeof hubOf>>;

/** Presses the control of that name: a button, a link, a tab. A count after the name is left out. */
export async function press({ browser }: OpenedPage, name: string): Promise<void> {
	const find = `[...document.querySelectorAll("button, a, [role=option]")].find((one) => {
		const name = one.ariaLabel ?? one.textContent.trim();
		return one.checkVisibility() && [name, name.replace(/\\s*\\d+$/, "")].includes(${JSON.stringify(name)});
	})`;
	await browser.wait(`(() => {
		document.querySelector("[data-test-press]")?.removeAttribute("data-test-press");
		const found = ${find};
		found?.setAttribute("data-test-press", "");
		return found !== undefined && !found.disabled;
	})()`);
	await browser.click("[data-test-press]");
}

export const shows = ({ browser }: OpenedPage, words: string) =>
	browser.wait(`document.body.innerText.includes(${JSON.stringify(words)})`);

/** Nothing on the page is wider than the page. */
export async function assertFits({ browser }: OpenedPage, where: string): Promise<void> {
	const wide = await browser.evaluate<string[]>(`[...document.querySelectorAll("body, [data-hub-content], main")]
		.filter((one) => one.scrollWidth > one.clientWidth + 1)
		.map((one) => one.tagName + "." + one.className + " " + one.scrollWidth + " > " + one.clientWidth)`);
	assert.deepEqual(wide, [], where);
	assert.equal(await browser.evaluate("document.documentElement.scrollWidth <= innerWidth"), true, where);
}

/** No two of the boxes `selector` matches lie over each other. */
export async function assertApart({ browser }: OpenedPage, selector: string): Promise<void> {
	const over = await browser.evaluate<number>(`(() => {
		const boxes = [...document.querySelectorAll(${JSON.stringify(selector)})].map((one) => one.getBoundingClientRect());
		return boxes.flatMap((one, index) => boxes.slice(index + 1).filter((next) =>
			one.left < next.right - 1 && next.left < one.right - 1 && one.top < next.bottom - 1 && next.top < one.bottom - 1,
		)).length;
	})()`);
	assert.equal(over, 0, `${selector} overlap`);
}

/** The open drawer lies inside the page, nothing in it is wider than it. */
export async function assertDrawerFits({ browser }: OpenedPage, kind: string) {
	const drawer = `[data-hub-drawer="${kind}"]`;
	await browser.settled(drawer);
	const placed = await browser.evaluate<Record<string, boolean>>(`(() => {
		const one = document.querySelector(${JSON.stringify(drawer)});
		const { left, right, bottom } = one.getBoundingClientRect();
		return {
			inside: left >= -1 && right <= innerWidth + 1 && bottom <= innerHeight + 1,
			fits: one.scrollWidth <= one.clientWidth + 1,
		};
	})()`);
	assert.deepEqual(placed, { inside: true, fits: true }, kind);
	return browser.box(drawer);
}

type Placed = {
	readonly nav: { readonly left: number; readonly right: number; readonly bottom: number; readonly rem: number };
	readonly content: { readonly left: number; readonly top: number };
	readonly direction: string;
	readonly cut: boolean;
};

const placed = ({ browser }: OpenedPage) =>
	browser.evaluate<Placed>(`(() => {
		const nav = document.querySelector('nav[aria-label="Work Hub views"]');
		const content = nav.nextElementSibling.getBoundingClientRect();
		const { left, right, bottom, width } = nav.getBoundingClientRect();
		const rem = width / parseFloat(getComputedStyle(document.documentElement).fontSize);
		return {
			nav: { left, right, bottom, rem },
			content: { left: content.left, top: content.top },
			direction: getComputedStyle(nav).flexDirection,
			cut: nav.scrollWidth > nav.clientWidth,
		};
	})()`);

/** The navigation is a column 14rem wide at the page's left, with the view beside it. */
export async function assertSideNavigation(started: OpenedPage, where: string): Promise<void> {
	const { nav, content, direction, cut } = await placed(started);
	assert.deepEqual(
		{ direction, left: nav.left, rem: nav.rem, cut },
		{ direction: "column", left: 0, rem: 14, cut: false },
		where,
	);
	assert.ok(content.left >= nav.right && content.top < nav.bottom, `${where}: the view is beside the navigation`);
}

/** The navigation is a row across the page's top, with the view under it. */
export async function assertTopNavigation(started: OpenedPage, where: string): Promise<void> {
	const { nav, content, direction } = await placed(started);
	assert.deepEqual(
		{ direction, left: nav.left, contentLeft: content.left },
		{ direction: "row", left: 0, contentLeft: 0 },
		where,
	);
	assert.ok(content.top >= nav.bottom, `${where}: the view is under the navigation`);
}

export async function look(started: OpenedPage, name: string): Promise<void> {
	await started.browser.screenshot(join(SHOTS, `work-hub-${name}.png`));
}

/** Neither the page nor the server reported anything. */
export async function assertQuiet({ browser, server }: OpenedPage): Promise<void> {
	assert.deepEqual(await browser.leave(), []);
	assert.deepEqual(browser.errors, []);

	assert.deepEqual([server.errors, server.pageErrors], [[], []]);
}

/** Selects the mode from the open hub, including on a phone's scrolling navigation. */
export async function appearance({ browser }: OpenedPage, mode: AppearanceMode): Promise<void> {
	await browser.click(`[data-hub-appearance-option="${mode}"]`);
	await browser.wait(`document.querySelector('[data-hub-appearance="${mode}"]')`);
}

/** A snapshot of computed properties, including custom properties and pseudo-elements. */
export async function styleOf(
	{ browser }: OpenedPage,
	selector: string,
	properties: readonly string[],
	pseudo?: string,
): Promise<Record<string, string>> {
	return browser.evaluate(`(() => {
  const element = document.querySelector(${JSON.stringify(selector)});
  if (!element) throw new Error("No element for " + ${JSON.stringify(selector)});
  const style = getComputedStyle(element, ${JSON.stringify(pseudo)});
  return Object.fromEntries(${JSON.stringify(properties)}.map(name => [name, style.getPropertyValue(name) || style[name] || ""]));
 })()`);
}

/** Opens a finished turn. The same scripted worker stays available for follow-up questions. */
export async function chatOn(started: OpenedPage): Promise<{ session: SessionId }> {
	const { browser, server } = started;
	const workspace = await server.host.root(async (within) => (await within.get(Things, {})).pi({}, within), context);
	const answer = [
		"## Search index",
		"",
		"- Read the catalog",
		"- Build the index",
		"",
		"```ts",
		"const total = 24;",
		"```",
		"",
		"See the [index notes](#index).",
	].join("\n");
	const script = [callAnswer("codemode", { code: "return { entries: 24 };" }), answer, "The index is ready."];
	const provider = await testModelProvider(server, { workspace, by: started.as, script }, context);
	const session = await sessionOn(started, "Search index", provider);
	await openSession(started, session);
	await browser.type("[data-message]", "How many entries are ready to index?");
	await browser.click("[data-composer-send]");
	await browser.wait(
		`document.querySelector('[data-transcript-answer-foot]') && document.querySelector('[data-transcript-answer] pre')`,
	);
	return { session };
}

/** Only finite animations can settle; progress spinners, for example, never do. */
export async function shot(started: OpenedPage, name: string): Promise<void> {
	await started.browser.evaluate(`document.fonts.ready.then(() => true)`);
	await started.browser.wait(
		`document.getAnimations().every(animation => animation.playState !== "running" || animation.effect.getTiming().iterations === Infinity)`,
	);
	await look(started, name);
}
