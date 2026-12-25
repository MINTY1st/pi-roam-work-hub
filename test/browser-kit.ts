// The hub in Chromium on a real server, for the browser tests: opening it, finding one's way, and what must hold there.
import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import {
	BACKGROUND_CONTEXT as context,
	type SessionId,
	SIGN_IN_STORAGE,
	sessionOf,
	until,
} from "@earendil-works/pi-roam/v1";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	Browser,
	callAnswer,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	person,
	SHOTS,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
	type Viewport,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { OperationId } from "../src/contract.ts";
import { type ExecutionState, WorkHubRemote } from "../src/own.ts";
import type { AppearanceMode } from "../src/web/appearance.tsx";
import { pluginCopy, providerPlugin, quicken } from "./plugin-copy.ts";

/** Keeps the page's sockets, so a test can cut them, and what the page sends on them, as text. */
const KEEP_SOCKETS = `
	window.testSockets = [];
	window.testSent = [];
	window.WebSocket = class extends WebSocket {
		constructor(...given) { super(...given); window.testSockets.push(this); }
		send(data) {
			window.testSent.push(typeof data === "string" ? data : new TextDecoder().decode(data));
			super.send(data);
		}
	};
`;

export const ENTRY = 'a[aria-label^="Work Hub"]';
let plugins: string[] = [];
let page: OpenedPage | undefined;
let guest: Browser | undefined;
let ghFolder: string | undefined;
const PATH = process.env.PATH;

/** Closes the page and removes its plugin: for a test file's `afterEach`. */
export async function closed(): Promise<void> {
	await guest?.close();
	guest = undefined;
	await page?.close(context);
	page = undefined;
	for (const plugin of plugins) await rm(plugin, { recursive: true, force: true });
	plugins = [];
	if (ghFolder) await rm(ghFolder, { recursive: true, force: true });
	ghFolder = undefined;
	process.env.PATH = PATH;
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
	/** A temporary fixture directory handed to closed() for cleanup, never an installed plugin. */
	readonly extraPlugin?: string;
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
	if (options.extraPlugin) plugins.push(options.extraPlugin);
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

/** The same server in a browser of its own, signed in as someone else, whom the session is shared with. */
export async function asGuest(started: OpenedPage, session: SessionId): Promise<OpenedPage> {
	const { server, origin } = started;
	const { reader, token } = await server.host.root(async (scope) => {
		const root = await (await scope.get(Things, {})).pi({}, scope);
		const reader = await person(server, { name: "Reader", in: [root, session] }, scope);
		const { person: id, name } = reader;
		const asked = {
			person: id,
			name,
			provider: "test",
			subject: id,
			label: "browser test",
			kind: "browser",
		} as const;
		return { reader, token: (await (await scope.get(SignIns, {})).issue(asked, scope)).token };
	}, context);
	const browser = await Browser.start();
	guest = browser;
	await browser.size(DESKTOP);
	await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: KEEP_SOCKETS });
	await browser.open(`${origin}/_pi-roam/signed-in`);
	await browser.evaluate(`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(token)})`);
	return { ...started, browser, as: reader, open: (path) => browser.open(`${origin}${path}`) };
}

/** What the provider was asked, in order. */
export async function providerCalls(): Promise<string[]> {
	const [, provider = assert.fail("no provider")] = plugins;
	return (await readFile(join(provider, "calls"), "utf8")).trim().split("\n");
}

/** What the provider reports of the design from now on, besides what it always does. */
export async function providerReports(more: object): Promise<void> {
	const [, provider = assert.fail("no provider")] = plugins;
	await writeFile(join(provider, "report"), JSON.stringify(more));
}

/** Puts a `gh` that answers this first on the server's path, until `closed`. */
export async function ghAnswers(answer: object): Promise<void> {
	ghFolder ??= await mkdtemp(join(tmpdir(), "work-hub-gh-"));
	const program = join(ghFolder, "gh");
	await writeFile(program, `#!/bin/sh\ncat <<'END'\n${JSON.stringify(answer)}\nEND\n`);
	await chmod(program, 0o755);
	process.env.PATH = `${ghFolder}:${PATH}`;
}

/** A task of a new project whose managed run has come to its gate, reporting `more` of its design. */
export async function runAtGate(hub: Hub, title: string, more: object) {
	await providerReports(more);
	const { projectId } = await hub.createProject({ title: "Payments" }, context);
	const { taskId } = await hub.createTask({ projectId, title }, context);
	const operationId = "operation-gate" as OperationId;
	const { runId } = await hub.startManagedRun({ taskId, goal: "Up to the pull request", operationId }, context);
	await runReaches(hub, "awaiting_approval");
	return { projectId, taskId, runId };
}

export async function runReaches(hub: Hub, state: ExecutionState): Promise<void> {
	const isThere = ({ devflows: [run] }: typeof hub.snapshot.value) => run?.executionState === state;
	await until(hub.snapshot, isThere, within(state, context));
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
		// Pi's click samples a point before dispatch; it can miss a control mid-slide.
		const drawer = found?.closest("[data-hub-drawer]");
		if (drawer?.hasAttribute("data-starting-style") ||
			drawer?.getAnimations().some(effect => effect.transitionProperty === "transform")) return false;
		found?.setAttribute("data-test-press", "");
		return found !== undefined && !found.disabled;
	})()`);
	await browser.click("[data-test-press]");
}

export const shows = ({ browser }: OpenedPage, words: string) =>
	browser.wait(`document.body.innerText.includes(${JSON.stringify(words)})`);

/** Waits until the first `selector` is seen, is no more, or has the focus. */
export const has = ({ browser }: OpenedPage, selector: string) =>
	browser.wait(`document.querySelector(${JSON.stringify(selector)})?.checkVisibility() === true`);
export const gone = ({ browser }: OpenedPage, selector: string) =>
	browser.wait(`document.querySelector(${JSON.stringify(selector)}) === null`);
export const holdsFocus = ({ browser }: OpenedPage, selector: string) =>
	browser.wait(`document.activeElement?.matches(${JSON.stringify(selector)})`);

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

/** Opens a finished turn, which `more` ends. The same scripted worker stays available for follow-up questions. */
export async function chatOn(started: OpenedPage, more: readonly string[] = []): Promise<{ session: SessionId }> {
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
		"See the [index notes](https://example.com/index).",
		...more.flatMap((paragraph) => ["", paragraph]),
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

/** Only finite time-based effects settle. Scroll timelines and spinners never finish. */
export async function shot(started: OpenedPage, name: string): Promise<void> {
	await started.browser.evaluate(`document.fonts.ready.then(() => true)`);
	await started.browser.wait(
		`document.getAnimations().every(animation => animation.timeline !== document.timeline || animation.playState !== "running" || animation.effect.getTiming().iterations === Infinity)`,
	);
	await look(started, name);
}

/** Chooses a view from the coding app's + menu. */
export async function addView({ browser }: OpenedPage, part: string) {
	await browser.click('[aria-label="Add a view"]');
	await browser.click(`[data-coding-add-item="${part}"]`);
	await browser.wait(`!document.querySelector('[role="menu"]')`);
}

/** Drops on a peer tab's first half or near a pane body's edge to make a split. */
export async function dragTab(
	{ browser }: OpenedPage,
	tab: string,
	target: string,
	edge: "before" | "bottom" | "right",
) {
	const button = `${tab} [role="tab"]`;
	await browser.settled(button);
	const { x: left, y: top, width, height } = await browser.box(target);
	const across = edge === "before" ? 8 : edge === "right" ? width - 24 : width / 2;
	await browser.drag(button, left + across, top + (edge === "bottom" ? height - 24 : height / 2));
}

/** Selects a real local fixture in the file chooser opened by Attach, never an account file. */
export async function attachFile({ browser }: OpenedPage, path = resolve("LICENSE")) {
	await browser.call("Page.setInterceptFileChooserDialog", { enabled: true });
	try {
		await browser.evaluate(
			`(() => {
				const chooser = document.querySelector('input[type=file]');
				chooser.removeAttribute("data-chosen");
				chooser.addEventListener('click', () => chooser.dataset.chosen="", {once:true});
			})()`,
		);
		await browser.click("[data-composer-attach]");
		const document = await browser.call("DOM.getDocument");
		assert.ok(document && typeof document === "object" && "root" in document);
		const { root } = document;
		assert.ok(root && typeof root === "object" && "nodeId" in root);
		const input = await browser.call("DOM.querySelector", {
			nodeId: root.nodeId,
			selector: "input[type=file][data-chosen]",
		});
		assert.ok(
			input && typeof input === "object" && "nodeId" in input && input.nodeId,
			"Attach opened the file chooser",
		);
		await browser.call("DOM.setFileInputFiles", { nodeId: input.nodeId, files: [path] });
		await browser.wait(
			`document.querySelector('[data-message] [data-file-chip="name"]')?.textContent === ${JSON.stringify(basename(path))}`,
		);
	} finally {
		await browser.call("Page.setInterceptFileChooserDialog", { enabled: false });
	}
}

/** Where a key of the tests is on the keyboard, and what it types. */
const KEYS: Readonly<Record<string, { readonly code: string; readonly keyCode: number }>> = {
	"[": { code: "BracketLeft", keyCode: 219 },
	"]": { code: "BracketRight", keyCode: 221 },
	"/": { code: "Slash", keyCode: 191 },
	"?": { code: "Slash", keyCode: 191 },
	Tab: { code: "Tab", keyCode: 9 },
};
const SHIFT = 8;

/** Presses a key where the focus is, down and up, as a keyboard does. */
export async function pressKey({ browser }: OpenedPage, key: string, isShifted = key === "?"): Promise<void> {
	const letter = key.toUpperCase();
	const { code, keyCode } = KEYS[key] ?? { code: `Key${letter}`, keyCode: letter.charCodeAt(0) };
	const event = { key, code, windowsVirtualKeyCode: keyCode, modifiers: isShifted ? SHIFT : 0 };
	const typed = key.length === 1 ? { text: key } : {};
	await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event, ...typed });
	await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
}

/** Drags the first `selector` to the middle of `target`, a little below its top; `held` runs before the drop. */
export async function dragTo(
	{ browser }: OpenedPage,
	selector: string,
	target: string,
	held?: () => Promise<void>,
): Promise<void> {
	const { x: left, y: top, width } = await browser.box(target);
	await browser.drag(selector, left + width / 2, top + 60, held);
}
