// The hub beside a session's chat, on stand-ins: who gets the pane, and what it shows and does there.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import type { ProjectId } from "../src/contract.ts";
import type { DevflowRun } from "../src/own.ts";
import { hubPath } from "../src/web/hub-kit.tsx";
import { type SidePaneRoute, WorkHubSidePane } from "../src/web/side-pane-route.ts";
import {
	aHub,
	aProject,
	aRun,
	askedForHub,
	aTask,
	closed,
	has,
	hubCalls,
	opened,
	PROJECT,
	RUN,
	SESSION,
	SidePaneAlone,
	SideParts,
	shows,
	task,
} from "./web-kit.tsx";

afterEach(closed);

const SOON = { timeout: 5000 };
const searchHub = aHub({ projects: [aProject()] });
/** The hub's entries beside a chat, as the page's "+" menu finds them. */
const offered = () => document.querySelector("[data-side-parts]")?.textContent;

it("T148 only an owner's session offers the hub beside its chat", async () => {
	const beside = `${WorkHubSidePane.part} beside menu one commands`;
	await opened(searchHub, { node: <SideParts /> });
	await waitFor(() => assert.equal(offered(), beside), SOON);
	await closed();
	const other = await opened(searchHub, { owner: false, node: <SideParts /> });
	await new Promise((resolve) => setTimeout(resolve, 100));
	assert.equal(offered(), "");
	assert.equal(askedForHub(other), false);
});

it("T148 the pane itself shows anyone else that it is not available, and asks for nothing", async () => {
	const other = await opened(searchHub, { owner: false, address: "/", node: <SidePaneAlone /> });
	await waitFor(() => assert.match(document.body.textContent ?? "", /not available/i), SOON);
	assert.equal(shows("Search revamp"), false);
	assert.equal(askedForHub(other), false);
});

const OTHER = "project-2" as ProjectId;
const PANE = "[data-hub-side-pane]";
type Page = Awaited<ReturnType<typeof opened>>;
const one = (selector: string) => document.querySelector<HTMLElement>(selector);
const pane = () => within(one(PANE) ?? document.body);
const linked = { projects: [aProject()], tasks: [aTask("own", { sessionId: SESSION, column: "review" })] };
const atGate = (more: Partial<DevflowRun> = {}) =>
	aRun({ gateStatus: "awaiting_approval", currentStage: "design", ...more });
/** The session's project, and another one whose run waits for its owner. */
const twoProjects = aHub({
	projects: [aProject(), aProject({ projectId: OTHER, title: "Billing" })],
	tasks: [
		aTask("sibling", { column: "review", order: 0 }),
		aTask("own", { sessionId: SESSION, column: "review", order: 1 }),
		aTask("foreign", { projectId: OTHER, column: "review" }),
	],
	devflows: [atGate({ projectId: OTHER, title: "Invoice run" })],
});

async function besideChat(snapshot: Parameters<typeof opened>[0], start?: SidePaneRoute, language = "en") {
	const page = await opened(snapshot, { address: "/", language, node: <SidePaneAlone start={start} /> });
	await waitFor(() => assert.equal(has(PANE), true), SOON);
	return page;
}

const cards = () => [...document.querySelectorAll<HTMLElement>("[data-hub-task]")].map((card) => card.dataset.hubTask);
const press = (name: string | RegExp) => fireEvent.click(pane().getByRole("button", { name }));
const pressed = (name: string | RegExp) => pane().getByRole("button", { name }).getAttribute("aria-pressed");
/** The address of the link `name`, as the page's own path. */
const target = (name: string) => pane().getByRole("link", { name }).getAttribute("href");
const decisions = (page: Page) =>
	hubCalls(page).map(([method, input]) => {
		const { runId, action } = input as { readonly runId: string; readonly action: string };
		return [method, runId, action];
	});

it("T149 the pane starts at what belongs to the session, its own tasks first, and shows all at a press", async () => {
	await besideChat(twoProjects);
	assert.equal(pressed("This session"), "true");
	assert.deepEqual(cards(), ["own", "sibling"]);
	press("All");
	await waitFor(() => assert.deepEqual(cards().toSorted(), ["foreign", "own", "sibling"]), SOON);
	assert.equal(has('[data-hub-column="backlog"]'), false);
	press(/^Backlog/);
	await waitFor(() => assert.equal(has('[data-hub-column="backlog"]'), true), SOON);
	assert.equal(has('[data-hub-column="review"]'), false);
});

it("T149 approvals that wait in other projects are one press away while the session's items show", async () => {
	await besideChat(twoProjects);
	assert.equal(shows("1 approval waiting in other projects"), true);
	press("Show all approvals");
	await waitFor(() => assert.equal(shows("Invoice run"), true), SOON);
	assert.equal(pressed(/^Approvals/), "true");
	assert.equal(pressed("All"), "true");
	assert.equal(shows("waiting in other projects"), false);
});

it("T149 a session without any items starts at all, with nothing to narrow", async () => {
	await besideChat(aHub({ projects: [aProject()], tasks: [aTask("one")] }), { tab: "board", scope: "session" });
	assert.deepEqual(cards(), ["one"]);
	assert.equal(shows("This session"), false);
});

it("T149 a task's details and its gate's decision open over the pane, and the chat stays", async () => {
	const run = atGate({ taskId: task("own"), managed: true, attempt: 1, executionState: "awaiting_approval" });
	const page = await besideChat(aHub({ ...linked, devflows: [run] }));
	const address = location.href;
	press("Task own");
	await waitFor(() => assert.equal(has('[data-hub-drawer="task"] [data-hub-execution]'), true), SOON);
	const drawer = within(one('[data-hub-drawer="task"]') ?? document.body);
	fireEvent.click(drawer.getByRole("button", { name: "Approve & continue" }));
	await waitFor(() => assert.deepEqual(decisions(page), [["decideGate", RUN, "approve"]]), SOON);
	assert.equal(location.href, address);
	assert.equal(shows("Page"), true);
});

it("T149 the approvals are decided in the pane, those that need the owner first", async () => {
	const underWay = aRun({ runId: "run-2" as DevflowRun["runId"], title: "Quiet run", taskId: task("own") });
	const stages = aRun().stages.map((stage) =>
		stage.stage === "design" ? { ...stage, summary: "Two shards" } : stage,
	);
	const page = await besideChat(aHub({ ...linked, devflows: [underWay, atGate({ stages })] }));
	press("Open approval inbox");
	await waitFor(() => assert.equal(pressed(/^Approvals/), "true"), SOON);
	const runs = [...document.querySelectorAll<HTMLElement>("[data-hub-run]")].map((card) => card.dataset.hubRun);
	assert.deepEqual(runs, [RUN, "run-2"]);
	assert.equal(shows("Two shards"), true);
	assert.equal(target("Index rebuild"), hubPath({ view: "devflow", runId: RUN }));
	press("Approve & continue");
	await waitFor(() => assert.deepEqual(decisions(page), [["decideGate", RUN, "approve"]]), SOON);
});

it("T149 the projects show their settled specs, and lead to the full hub's views of them", async () => {
	const specs = [{ specId: "spec-1", title: "Under 100 ms", detail: "At the median", createdAtMs: 0, updatedAtMs: 0 }];
	await besideChat(aHub({ ...linked, projects: [aProject({ specs: specs as never })] }), { tab: "projects" });
	assert.equal(shows("Under 100 ms"), false);
	press("Settled specs (1)");
	await waitFor(() => assert.equal(shows("Under 100 ms"), true), SOON);
	assert.equal(target("Search revamp"), hubPath({ view: "project", projectId: PROJECT, tab: "knowledge" }));
	assert.equal(target("Pipelines"), hubPath({ view: "project", projectId: PROJECT, tab: "devflow" }));
});

it("T149 the full hub opens at the view that the pane shows", async () => {
	await besideChat(twoProjects);
	const project = { view: "project", projectId: PROJECT, tab: "knowledge" } as const;
	assert.equal(target("Open full Work Hub"), hubPath({ view: "board" }));
	press("Projects");
	await waitFor(() => assert.equal(target("Open full Work Hub"), hubPath(project)), SOON);
	press("All");
	await waitFor(() => assert.equal(target("Open full Work Hub"), hubPath({ view: "projects" })), SOON);
	press(/^Approvals/);
	await waitFor(() => assert.equal(target("Open full Work Hub"), hubPath({ view: "devflow", runId: null })), SOON);
});

it("T149 a task made in the pane belongs to the session", async () => {
	const page = await besideChat(aHub(linked));
	press("New task");
	const form = within(await page.screen.findByRole("form", { name: "New task" }));
	fireEvent.change(form.getByLabelText(/^Title/), { target: { value: "Follow up" } });
	fireEvent.click(form.getByRole("button", { name: "Save" }));
	await waitFor(() => assert.equal(hubCalls(page).length, 1), SOON);
	const [method, input] = hubCalls(page)[0] ?? [];
	const { projectId, title, sessionId } = input as Record<string, unknown>;
	assert.deepEqual([method, projectId, title, sessionId], ["createTask", PROJECT, "Follow up", SESSION]);
});

it("T149 an empty hub offers the sample project and the brief intake", async () => {
	const page = await besideChat(aHub());
	press("Brief intake");
	await waitFor(() => assert.equal(has('[data-hub-drawer="handoff"]'), true), SOON);
	assert.deepEqual(hubCalls(page), []);
});

it("T149 the pane speaks Japanese", async () => {
	await besideChat(twoProjects, undefined, "ja");
	for (const said of ["このセッション", "すべて", "他の案件に承認待ち 1 件"]) assert.equal(shows(said), true, said);
	assert.ok(pane().getByRole("link", { name: "Work Hub を全画面で開く" }));
});
