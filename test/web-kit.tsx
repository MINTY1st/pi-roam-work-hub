// The hub's page stand-in: a server holding a hub the test sets, the title bar as a row of its items, the coding
// rail's sections as they are contributed, and the page at the address.
import assert from "node:assert/strict";
import { allow, bool, BACKGROUND_CONTEXT as context, deny, plugin } from "@earendil-works/pi-roam/v1";
import { DESKTOP, ids } from "@earendil-works/pi-roam/v1/testing";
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
import type { ComponentType, ReactNode } from "react";
import type { DevflowRunId, ProjectId, TaskId } from "../src/contract.ts";
import { firstStages, summaryOf } from "../src/domain/devflow-logic.ts";
import {
	type DevflowRun,
	OWNER_METHODS,
	type Project,
	SHARED_METHODS,
	type Task,
	WorkHubRemote,
	type WorkHubSnapshot,
} from "../src/own.ts";
import { hubPath } from "../src/web/hub-kit.tsx";
import type { WorkHubRoute } from "../src/web/work-hub-route.ts";
import workHubWeb from "../src/web.tsx";

export const PROJECT = "project-1" as ProjectId;
export const RUN = "run-1" as DevflowRunId;
export const task = (id: string) => id as TaskId;
const AT = Date.UTC(2026, 11, 1);

export function aProject(more: Partial<Project> = {}): Project {
	return {
		projectId: PROJECT,
		briefId: null,
		title: "Search revamp",
		summary: "Faster search",
		background: "People wait too long.",
		status: "active",
		specs: [],
		adrs: [],
		diagram: { title: "", direction: "lr", nodes: [], edges: [] },
		createdAtMs: AT,
		updatedAtMs: AT,
		...more,
	};
}

export function aTask(id: string, more: Partial<Task> = {}): Task {
	return {
		taskId: task(id),
		projectId: PROJECT,
		title: `Task ${id}`,
		description: "",
		column: "backlog",
		priority: "medium",
		order: 0,
		sessionId: null,
		startDate: null,
		dueDate: null,
		tags: [],
		createdAtMs: AT,
		updatedAtMs: AT,
		...more,
	};
}

export function aRun(more: Partial<DevflowRun> = {}): DevflowRun {
	return {
		runId: RUN,
		projectId: PROJECT,
		taskId: null,
		sessionId: null,
		title: "Index rebuild",
		branch: "devflow/index",
		prUrl: null,
		preset: "two_stage",
		currentStage: "design",
		gateStatus: "running",
		testsPassed: 0,
		testsTotal: 0,
		mustFixCount: 0,
		stages: firstStages("two_stage"),
		decisions: [],
		createdAtMs: AT,
		updatedAtMs: AT,
		...more,
	};
}

export function aHub(more: Partial<Pick<WorkHubSnapshot, "projects" | "tasks" | "devflows">> = {}): WorkHubSnapshot {
	const hub = { projects: [], tasks: [], devflows: [], ...more };
	return { version: 1, ...hub, summary: summaryOf(hub.projects, hub.tasks, hub.devflows) };
}

/** Whether the stand-in server takes the person for an owner still. */
const Admitted = plugin("test.work-hub").local("admitted", { version: 1, params: {}, members: { admitted: bool() } });

export const admission = standInValue<boolean>(true);
export const hub = standInValue<WorkHubSnapshot>(aHub());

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
export function Rail() {
	const section = (useRegistry(CodingRailSections) ?? []).find(({ part }) => part === "minty.work-hub.rail-entry");
	if (section === undefined) return <p>No section</p>;
	const Section = section.component as ComponentType;
	return (
		<nav data-rail={section.slot}>
			<Section />
		</nav>
	);
}

type Opening = Partial<Omit<PageStandInsOptions, "answers">> & {
	readonly owner?: boolean;
	readonly route?: WorkHubRoute;
	/** Answers a call to the hub: by default with nothing. */
	readonly answers?: (call: StandInCall) => unknown;
	readonly node?: ReactNode;
};

export async function opened(snapshot: WorkHubSnapshot, opening: Opening = {}): Promise<PageStandIns> {
	const { owner = true, route = { view: "overview" }, answers = () => null, node = <Frame />, ...more } = opening;
	admission.set(true);
	hub.set(snapshot);
	page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner },
			address: hubPath(route),
			viewport: DESKTOP,
			answers: (call) => (call.contract === WorkHubRemote.name ? answers(call) : undefined),
			serve: [
				{
					serve: (host, calls) => {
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
							(_params, _principal, _admitted, self) => ({ snapshot: hub.watch(self), ...methods }) as never,
							{
								admit: (_params, _principal, self) =>
									self.derive([self.get(Admitted, {}).admitted], ([admitted]) =>
										admitted ? allow({}) : deny("not an owner"),
									),
							},
						);
					},
				},
			],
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
