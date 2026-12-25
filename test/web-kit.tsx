// The hub's page stand-in: a server holding a hub the test sets, the title bar as a row of its items, the coding
// rail's sections as they are contributed, and the page at the address.
import assert from "node:assert/strict";
import {
	allow,
	bool,
	constant,
	BACKGROUND_CONTEXT as context,
	deny,
	plugin,
	Request,
} from "@earendil-works/pi-roam/v1";
import { DESKTOP, ids, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	type PageStandInsOptions,
	pageStandIns,
	type StandInCall,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { componentOf, PageView, usePageView, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem, TitleBarTitle } from "@earendil-works/pi-roam/v1/web/chrome";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { SessionParts } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentType, type ReactNode, useState } from "react";
import {
	type ClosingInboxRequest,
	OWNER_METHODS,
	SHARED_METHODS,
	WorkHubRemote,
	type WorkHubSnapshot,
} from "../src/own.ts";
import { hubPath } from "../src/web/hub-kit.tsx";
import { WorkHubSidePaneView } from "../src/web/side-pane.tsx";
import type { SidePaneRoute } from "../src/web/side-pane-route.ts";
import type { WorkHubRoute } from "../src/web/work-hub-route.ts";
import workHubWeb from "../src/web.tsx";
import { aHub } from "./hub-data.ts";

export { aHub, aProject, aRun, aTask, PROJECT, RUN, task } from "./hub-data.ts";

/** Whether the stand-in server takes the person for an owner still. */
const Admitted = plugin("test.work-hub").local("admitted", { version: 1, params: {}, members: { admitted: bool() } });

export const admission = standInValue<boolean>(true);
export const hub = standInValue<WorkHubSnapshot>(aHub());
export const closingInbox = standInValue<ClosingInboxRequest[]>([]);

let page: PageStandIns | undefined;

function FakeTitleBarItem({ id, children }: { readonly id?: string; readonly children: ReactNode }) {
	return <div data-title-item={id}>{children}</div>;
}

function FakeTitle({ title }: { readonly title: ReactNode }) {
	return <div data-title="">{title}</div>;
}

/** What the chrome's frame draws: the page at the address. */
function Frame() {
	return <PageView current page={usePageView()} />;
}

/** The hub's section of the coding rail; the rail's own model is not needed to draw it. */
export function Rail({ part = "rail-entry" }: { readonly part?: "rail-entry" | "rail-runs" }) {
	const section = (useRegistry(CodingRailSections) ?? []).find((item) => item.part === `minty.work-hub.${part}`);
	if (section === undefined) return <p>No section</p>;
	const Section = section.component as ComponentType;
	return (
		<nav
			data-rail={section.slot}
			data-rail-order={section.order}
			data-rail-title={section.title === undefined ? undefined : ""}
		>
			<Section />
		</nav>
	);
}

/** The hub's entries beside a session's chat, each as the session's area is told to place it. */
export function SideParts() {
	const parts = (useRegistry(SessionParts) ?? []).filter(({ part }) => part.startsWith("minty.work-hub."));
	const words = parts.map((part) => {
		if (part.slot !== "side") return part.slot;
		return [part.part, part.placement, part.opens, part.tabs, part.commands && "commands"].join(" ");
	});
	return <p data-side-parts="">{words.join()}</p>;
}

export const SESSION = ids.session("session-1");

/** The hub's pane beside the chat of `SESSION`, though nothing offered it. */
export function SidePaneAlone({ start = { tab: "board" } }: { readonly start?: SidePaneRoute }) {
	const [value, setValue] = useState(start);
	const route = { value, inner: [], go: setValue, replace: setValue };
	return <WorkHubSidePaneView conversation={ROOT_CONVERSATION} route={route} session={SESSION} />;
}

/** The objects whose calls the test answers. */
const ANSWERED: readonly string[] = [WorkHubRemote.name, Request.name];

type Opening = Partial<Omit<PageStandInsOptions, "answers">> & {
	readonly owner?: boolean;
	readonly route?: WorkHubRoute;
	/** Answers a call to the hub: by default with nothing. */
	readonly answers?: (call: StandInCall) => unknown;
	readonly node?: ReactNode;
};

type Serve = NonNullable<PageStandInsOptions["serve"]>[number]["serve"];

/** Serves Pi Roam's own requests, which are only ever answered here; the answers are the test's to take. */
const serveRequests: Serve = (host, calls) => {
	host.serve(
		Request,
		(params) => {
			const methods = ["read", "answer", "decline", "withdraw"].map((method) => [
				method,
				(input: unknown, call: Parameters<typeof calls.answer>[1]) =>
					calls.answer({ contract: Request.name, params, method, args: input }, call),
			]);
			return Object.fromEntries(methods) as never;
		},
		{ admit: () => constant(allow({ granted: ["view", "respond"] })) },
	);
};

/** Serves the hub that the test set; its calls are the test's to answer. */
const serveHub: Serve = (host, calls) => {
	host.serve(Admitted, (_params, self) => ({ admitted: admission.watch(self) }));
	const methods = Object.fromEntries(
		Object.keys({ ...SHARED_METHODS, ...OWNER_METHODS }).map((method) => [
			method,
			(input: unknown, call: Parameters<typeof calls.answer>[1]) =>
				calls.answer({ contract: WorkHubRemote.name, params: {}, method, args: input }, call),
		]),
	);
	host.serve(
		WorkHubRemote,
		(_params, _principal, _admitted, self) =>
			({
				snapshot: hub.watch(self),
				closingInboxRequests: closingInbox.watch(self),
				...methods,
			}) as never,
		{
			admit: (_params, _principal, self) =>
				self.derive([self.get(Admitted, {}).admitted], ([admitted]) =>
					admitted ? allow({}) : deny("not an owner"),
				),
		},
	);
};

export async function opened(snapshot: WorkHubSnapshot, opening: Opening = {}): Promise<PageStandIns> {
	const { owner = true, route = { view: "board" }, answers = () => null, node = <Frame />, ...more } = opening;
	admission.set(true);
	hub.set(snapshot);
	closingInbox.set([]);
	page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner },
			address: hubPath(route),
			viewport: DESKTOP,
			answers: (call) => (ANSWERED.includes(call.contract) ? answers(call) : undefined),
			serve: [{ serve: serveHub }, { serve: serveRequests }],
			components: [componentOf(TitleBarItem, FakeTitleBarItem), componentOf(TitleBarTitle, FakeTitle)],
			builtIns: ["things", "transcript", "coding", "preferences"],
			facets: [{ name: "minty.work-hub", facet: workHubWeb }],
			...more,
		},
		context,
	);
	page.render(
		<>
			<p>Page</p>
			{node}
		</>,
	);
	await page.screen.findByText("Page");
	return page;
}

/** Closes the case's page, which must have reported nothing. */
export async function closed(): Promise<void> {
	const open = page;
	page = undefined;
	if (open === undefined) return;
	const { errors } = open;
	await open.close(context);
	assert.deepEqual(errors, []);
}

/** The answers the page gave to requests, each the request and the answer. */
export function requestAnswers(of: PageStandIns): (readonly [unknown, unknown])[] {
	return of.log.calls
		.filter(({ contract }) => contract === Request.name)
		.map((call) => [(call.params as { request: string }).request, call.args] as const);
}

/** The calls the page made to the hub, each its method and argument. */
export function hubCalls(of: PageStandIns): (readonly [string, unknown])[] {
	return of.log.calls
		.filter(({ contract }) => contract === WorkHubRemote.name)
		.map((call) => [call.method, call.args] as const);
}

export const ENTRY = '[data-title-item="minty.work-hub.entry"]';
export const entry = () => document.querySelector<HTMLElement>(ENTRY);
// Assertions compare these, never elements: a failed one would write out the whole page's tree, over and over.
export const has = (selector: string) => document.querySelector(selector) !== null;
export const shows = (words: string) => (document.body.textContent ?? "").includes(words);
/** Whether the page ever asked its server for the hub. */
export const askedForHub = (of: PageStandIns) => JSON.stringify(of.frames.sent()).includes(WorkHubRemote.name);
