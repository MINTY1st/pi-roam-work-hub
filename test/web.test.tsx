// The hub's page on stand-ins: who sees it, and what each view shows and sends.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import { homePath } from "@earendil-works/pi-roam/v1/web";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import type { Adr, Diagram } from "../src/own.ts";
import { hubPath } from "../src/web/hub-kit.tsx";
import type { WorkHubRoute } from "../src/web/work-hub-route.ts";
import {
	admission,
	aHub,
	aProject,
	aRun,
	askedForHub,
	aTask,
	closed,
	ENTRY,
	entry,
	has,
	hub,
	hubCalls,
	opened,
	PROJECT,
	Rail,
	RUN,
	shows,
} from "./web-kit.tsx";

afterEach(closed);

/** How long the page may take: what is missing fails by its assertion, not by the test's time. */
const SOON = { timeout: 5000 };
const waiting = aHub({ projects: [aProject()], devflows: [aRun({ gateStatus: "awaiting_approval" })] });

it("T034 an owner's title bar has the hub with its waiting approvals; no one else's page asks for it", async () => {
	const page = await opened(waiting, { address: "/" });
	await waitFor(() => assert.equal(entry()?.querySelector("[data-hub-approvals]")?.textContent, "1"), SOON);
	assert.equal(entry()?.querySelector("a")?.getAttribute("aria-label"), "Work Hub (1 approval waiting)");
	assert.equal(askedForHub(page), true);
	hub.set(aHub());
	await waitFor(() => assert.equal(has("[data-hub-approvals]"), false), SOON);
	await closed();
	const other = await opened(waiting, { address: "/", owner: false });
	await other.screen.findByText("Page");
	await new Promise((resolve) => setTimeout(resolve, 100));
	assert.equal(has(ENTRY), false);
	assert.equal(askedForHub(other), false);
});

it("T035 the app shows nothing of the hub to others, and clears at once when ownership ends", async () => {
	const other = await opened(waiting, { owner: false });
	await waitFor(() => assert.match(document.body.textContent ?? "", /not available/i), SOON);
	assert.equal(shows("Search revamp"), false);
	assert.equal(askedForHub(other), false);
	await closed();
	await opened(waiting);
	await waitFor(() => assert.equal(shows("Search revamp"), true), SOON);
	admission.set(false);
	await waitFor(() => assert.equal(has(ENTRY), false), SOON);
	assert.equal(shows("Search revamp"), false);
	assert.equal(shows("Index rebuild"), false);
	assert.match(document.body.textContent ?? "", /not available/i);
});

it("T036 the coding rail has the hub and its waiting approvals for an owner, and nothing for others", async () => {
	await opened(waiting, { address: "/", node: <Rail /> });
	await waitFor(() => assert.equal(has("[data-rail] [data-hub-approvals]"), true), SOON);
	const link = document.querySelector("[data-rail] a");
	assert.equal(link?.getAttribute("aria-label"), "Work Hub (1 approval waiting)");
	assert.equal(link?.textContent, "Work Hub1");
	assert.equal(has('[data-rail="header"]'), true);
	assert.equal(link?.getAttribute("href"), hubPath({ view: "overview" }));
	await closed();
	const other = await opened(waiting, { address: "/", owner: false, node: <Rail /> });
	await waitFor(() => assert.equal(document.querySelector("[data-rail]")?.textContent, ""), SOON);
	assert.equal(askedForHub(other), false);
});

const SPEC = { specId: "spec-1", title: "Answers in 200 ms", detail: "At the 95th percentile" };
const anAdr = (adrId: string, status: Adr["status"]): Adr => ({
	adrId,
	status,
	title: `Decision ${adrId}`,
	context: "Slow scans",
	decision: "Use an index",
	rationale: "Reads dominate",
	alternatives: "A cache",
	updatedAtMs: Date.UTC(2026, 11, 1),
});

/** Keeps what the page copies: the stand-in page has no clipboard of its own to read back. */
function clipboard(): string[] {
	const copied: string[] = [];
	Object.defineProperty(navigator, "clipboard", {
		configurable: true,
		value: { writeText: async (words: string) => void copied.push(words) },
	});
	return copied;
}

const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });

it("T037 specs and decisions: added, filtered and copied as Markdown, in English and Japanese", async () => {
	const project = aProject({ specs: [SPEC], adrs: [anAdr("one", "accepted"), anAdr("two", "deprecated")] });
	const route = { view: "project", projectId: PROJECT, tab: "knowledge" } as const;
	const page = await opened(aHub({ projects: [project] }), { route });
	const { screen } = page;
	await screen.findByText("Answers in 200 ms");
	const copied = clipboard();
	const copy = screen.getByRole("button", { name: "Copy Markdown brief" });
	// Elanor's stylesheet is not on the stand-in page: the button reads from it how long to say Copied.
	copy.style.setProperty("--semantic-duration-confirmation", "1s");
	fireEvent.click(copy);
	await waitFor(() => assert.equal(copied.length, 1), SOON);
	assert.match(copied[0] ?? "", /# Search revamp[\s\S]*Answers in 200 ms/);

	fireEvent.click(screen.getByRole("button", { name: "New spec" }));
	const form = within(await screen.findByRole("form", { name: "New spec" }));
	type(form.getByLabelText(/^Title/), "Works offline");
	fireEvent.click(form.getByRole("button", { name: "Save" }));
	await waitFor(() => assert.equal(hubCalls(page).length, 1), SOON);
	assert.deepEqual(hubCalls(page)[0], [
		"putSpec",
		{ projectId: PROJECT, spec: { title: "Works offline", detail: "" } },
	]);
	await closed();

	const decisions = await opened(aHub({ projects: [project] }), { route: { ...route, tab: "adr" } });
	await decisions.screen.findByText(/Decision one/);
	assert.equal(shows("Decision two"), false);
	assert.equal(shows("Superseded and deprecated (1)"), true);
	const filter = within(decisions.screen.getByRole("group", { name: "Show decisions" }));
	fireEvent.click(filter.getByRole("button", { name: "Deprecated" }));
	await waitFor(() => assert.equal(shows("Decision two"), true), SOON);
	assert.equal(shows("Decision one"), false);
	await closed();

	const japanese = await opened(aHub({ projects: [project] }), { route: { ...route, tab: "adr" }, language: "ja" });
	await japanese.screen.findByText(/Decision one/);
	assert.equal(shows("判断ログ"), true);
});

it("T038 the diagram draws its nodes and connections as SVG, and its labels only ever as text", async () => {
	const script = "<script>x</script>";
	const image = "<img onerror=a()>";
	const diagram: Diagram = {
		title: "",
		direction: "lr",
		nodes: [
			{ id: "a", label: script, subtitle: "", kind: "actor" },
			{ id: "b", label: "Index", subtitle: image, kind: "store" },
		],
		edges: [{ id: "e", from: "a", to: "b", label: image }],
	};
	const route = { view: "project", projectId: PROJECT, tab: "diagram" } as const;
	const page = await opened(aHub({ projects: [aProject({ diagram })] }), { route });
	await page.screen.findByRole("img", { name: "Diagram of Search revamp" });
	const drawing = document.querySelector("[data-hub-node]")?.closest("svg");
	assert.equal(drawing?.querySelectorAll("[data-hub-node]").length, 2);
	assert.equal(drawing?.querySelectorAll("[data-hub-edge] > path").length, 1);
	assert.equal(drawing?.querySelector("desc")?.textContent, "2 nodes, 1 connection");
	const texts = [...(drawing?.querySelectorAll("text") ?? [])].map(({ textContent }) => textContent);
	assert.deepEqual(texts, [image, "Actor", script, "Store", "Index", image]);
	assert.equal(has("svg script, svg img, main script, img"), false);

	const form = within(page.screen.getByRole("form", { name: "Add node" }));
	type(form.getByLabelText(/^Node label/), "Queue");
	fireEvent.click(form.getByRole("button", { name: "Add node" }));
	await waitFor(() => assert.equal(hubCalls(page).length, 1), SOON);
	const added = { id: "node-1", kind: "service", label: "Queue", subtitle: "" };
	const next = { ...diagram, nodes: [...diagram.nodes, added] };
	assert.deepEqual(hubCalls(page)[0], ["setDiagram", { projectId: PROJECT, diagram: next }]);
});

const SESSION = "session-42";
const tasks = [
	aTask("one", { sessionId: SESSION, startDate: "2026-12-01", dueDate: "2026-12-05" }),
	aTask("two", { column: "in_progress", priority: "urgent" }),
];

it("T039 tasks on a board of four columns and on a time line: moved, and linked to their session", async () => {
	const project = aProject();
	const page = await opened(aHub({ projects: [project], tasks }), { route: { view: "board" } });
	await page.screen.findByText("Task one");
	const columns = [...document.querySelectorAll<HTMLElement>("[data-hub-column]")];
	assert.deepEqual(
		columns.map((column) => [column.dataset.hubColumn, column.querySelectorAll("[data-hub-task]").length]),
		[
			["backlog", 1],
			["in_progress", 1],
			["review", 0],
			["done", 0],
		],
	);
	const session = page.screen.getByRole("link", { name: "Open session" });
	assert.match(session.getAttribute("href") ?? "", /session-42.*app=pi\.coding|app=pi\.coding.*session-42/);
	fireEvent.click(page.screen.getByRole("button", { name: "Move Task one to In progress" }));
	await waitFor(() => assert.equal(hubCalls(page).length, 1), SOON);
	assert.deepEqual(hubCalls(page)[0], ["updateTask", { taskId: "one", column: "in_progress" }]);

	fireEvent.click(page.screen.getByRole("button", { name: "Timeline" }));
	await waitFor(() => assert.equal(has('[data-hub-timeline="bars"]'), true), SOON);
	assert.equal(document.querySelectorAll('[data-hub-timeline="bars"] tbody tr').length, 1);
	const undated = page.screen.getByRole("region", { name: "Without dates" });
	assert.match(undated.textContent ?? "", /Task two/);
});

it("T040 a run shows its six stages and checks, and its gate holds approval back until findings are met", async () => {
	const found = aRun({ gateStatus: "awaiting_approval", testsPassed: 9, testsTotal: 10, mustFixCount: 2 });
	const page = await opened(aHub({ projects: [aProject()], devflows: [found] }), {
		route: { view: "devflow", runId: null },
	});
	const { screen } = page;
	const steps = within(await screen.findByRole("list", { name: "Stages of Index rebuild" }));
	assert.equal(steps.getAllByRole("listitem").length, 6);
	assert.equal(screen.getByRole("meter").getAttribute("aria-valuetext"), "9 / 10");
	assert.equal(shows("2 must-fix findings"), true);
	const approve = () => screen.getByRole<HTMLButtonElement>("button", { name: "Approve" });
	assert.equal(approve().disabled, true);

	fireEvent.click(screen.getByRole("button", { name: "Request changes" }));
	await waitFor(() => assert.equal(shows("Write what has to change."), true), SOON);
	assert.deepEqual(hubCalls(page), []);
	type(screen.getByLabelText(/^Note/), "Fix the leak");
	fireEvent.click(screen.getByRole("button", { name: "Request changes" }));
	await waitFor(() => assert.equal(hubCalls(page).length, 1), SOON);
	const decision = { runId: RUN, stage: "design", note: "Fix the leak", overrideMustFix: false };
	assert.deepEqual(hubCalls(page)[0], ["decideGate", { ...decision, action: "request_changes" }]);

	fireEvent.click(screen.getByRole("checkbox"));
	await waitFor(() => assert.equal(approve().disabled, false), SOON);
	fireEvent.click(approve());
	await waitFor(() => assert.equal(hubCalls(page).length, 2), SOON);
	assert.deepEqual(hubCalls(page)[1], ["decideGate", { ...decision, action: "approve", overrideMustFix: true }]);

	hub.set(aHub({ projects: [aProject()], devflows: [{ ...found, mustFixCount: 0, currentStage: "verify" }] }));
	await waitFor(() => assert.equal(has('[data-hub-must-fix="0"]'), true), SOON);
	assert.equal(screen.queryAllByRole("checkbox").length, 0);
	assert.equal(screen.getByLabelText<HTMLTextAreaElement>(/^Note/).value, "");
	fireEvent.click(approve());
	await waitFor(() => assert.equal(hubCalls(page).length, 3), SOON);
	const plain = { runId: RUN, stage: "verify", note: "", overrideMustFix: false, action: "approve" };
	assert.deepEqual(hubCalls(page)[2], ["decideGate", plain]);
});

it("T041 the handoff's preview follows the notes, and sending it opens the new project", async () => {
	const page = await opened(aHub(), {
		route: { view: "handoff" },
		answers: () => ({ projectId: PROJECT, taskIds: ["one"], runId: null }),
	});
	const { screen } = page;
	type(await screen.findByLabelText(/^Title/), "Search revamp");
	const notes = screen.getByLabelText(/^Brief notes/);
	type(notes, "## Specs\n- Fast");
	await waitFor(() => assert.equal(screen.getByLabelText<HTMLInputElement>("Spec 1").value, "Fast"), SOON);
	type(notes, "## Specs\n- Fast\n## Tasks\n- [ ] Build it\n- [ ] Drop it");
	await waitFor(() => assert.equal(screen.getByLabelText<HTMLInputElement>("Task 2").value, "Drop it"), SOON);
	fireEvent.click(screen.getByRole("button", { name: "Delete Task 2" }));
	await waitFor(() => assert.equal(screen.queryAllByLabelText("Task 2").length, 0), SOON);
	hub.set(aHub({ projects: [aProject()] }));
	fireEvent.click(screen.getByRole("button", { name: "Create project" }));
	await waitFor(() => assert.equal(hubCalls(page).length, 1), SOON);
	const [method, sent] = hubCalls(page)[0] ?? [];
	assert.equal(method, "intakeHandoff");
	assert.deepEqual(sent, {
		title: "Search revamp",
		summary: "",
		background: "",
		specs: [{ title: "Fast", detail: "" }],
		adrs: [],
		tasks: [{ title: "Build it", done: false }],
		priority: "medium",
		dueDate: null,
		sessionId: null,
	});
	await screen.findByRole("heading", { name: "Settled specs" });
});

it("T042 on a phone: a compact entry, one column at a time, and the time line as an agenda", async () => {
	const project = aProject();
	const page = await opened(aHub({ projects: [project], tasks }), { route: { view: "board" }, viewport: PHONE });
	await page.screen.findByText("Task two");
	assert.equal(entry()?.querySelector("a")?.getAttribute("aria-label"), "Work Hub");
	assert.equal(entry()?.textContent, "");
	const columns = () => [...document.querySelectorAll<HTMLElement>("[data-hub-column]")].map((one) => one.dataset);
	assert.deepEqual(
		columns().map(({ hubColumn }) => hubColumn),
		["in_progress"],
	);
	fireEvent.click(page.screen.getByRole("button", { name: "Backlog (1)" }));
	await waitFor(() => assert.equal(columns()[0]?.hubColumn, "backlog"), SOON);
	assert.equal(shows("Task one"), true);
	fireEvent.click(page.screen.getByRole("button", { name: "Timeline" }));
	await waitFor(() => assert.equal(has('[data-hub-timeline="agenda"]'), true), SOON);
	assert.equal(has('[data-hub-timeline="bars"]'), false);
});

/** What to press on the way through every view, and what the view then says, in each language. */
const WALK = {
	en: [
		["Overview", "Active projects"],
		["Board & timeline", "Backlog"],
		["Timeline", "Without dates"],
		["Projects", "New project"],
		["Search revamp", "Settled specs"],
		["Decisions", "New decision"],
		["Diagram", "No nodes yet."],
		["Tasks", "New task"],
		["Pipelines", "New pipeline run"],
		["Approval gates", "Request changes"],
		["Brief intake", "Brief notes"],
	],
	ja: [
		["概要", "進行中の案件"],
		["カンバンと予定", "未着手"],
		["タイムライン", "日付なし"],
		["案件", "新しい案件"],
		["Search revamp", "確定仕様"],
		["判断ログ", "新しい判断"],
		["図解", "ノードはまだありません。"],
		["タスク", "新しいタスク"],
		["パイプライン", "新しいパイプライン実行"],
		["承認ゲート", "差し戻す"],
		["ブリーフ起票", "ブリーフ・メモ"],
	],
} as const;

for (const language of ["en", "ja"] as const) {
	it(`T076 the web facet under src/ leads through every view in the reader's language (${language})`, async () => {
		await opened(aHub({ ...waiting, tasks: [aTask("one")] }), { language });
		const control = (name: string) =>
			[...document.querySelectorAll<HTMLElement>("nav a, main a, main button")].find(
				({ textContent }) => textContent?.trim() === name,
			);
		for (const [name, words] of WALK[language]) {
			await waitFor(() => assert.equal(control(name) !== undefined, true, name), SOON);
			control(name)?.click();
			const said = () => document.querySelector("main")?.textContent ?? "";
			await waitFor(() => assert.equal(said().includes(words), true, `${name}: ${words}`), SOON);
		}
	});
}

for (const [language, label] of [
	["en", "Brief ABC-01"],
	["ja", "ブリーフ ABC-01"],
] as const) {
	it(`T089 a project shows the ID of its brief on its card and its page, and none without one (${language})`, async () => {
		const named = aProject({ briefId: "ABC-01" });
		await opened(aHub({ projects: [named] }), { language, route: { view: "projects" } });
		await waitFor(() => assert.equal(shows("Search revamp"), true), SOON);
		assert.equal(document.querySelector("[data-hub-brief-id]")?.textContent, label);
		document.querySelector<HTMLElement>("main li a")?.click();
		await waitFor(() => assert.equal(document.querySelector("main h1")?.textContent, "Search revamp"), SOON);
		assert.equal(document.querySelector("[data-hub-brief-id]")?.textContent, label);
		hub.set(aHub({ projects: [aProject()] }));
		await waitFor(() => assert.equal(has("[data-hub-brief-id]"), false), SOON);
		assert.equal(document.querySelector("main h1")?.textContent, "Search revamp");
	});
}

it("T089 a stage shows its whole summary, its line breaks kept", async () => {
	const summary = "Plan\n\n1. Build the index\n2. Move the readers";
	const stages = aRun().stages.map((stage, index) => (index === 0 ? { ...stage, summary } : stage));
	await opened(aHub({ projects: [aProject()], devflows: [aRun({ stages })] }), {
		route: { view: "devflow", runId: null },
	});
	await waitFor(() => assert.equal(has("[data-hub-step-summary]"), true), SOON);
	const [shown, ...more] = document.querySelectorAll<HTMLElement>("[data-hub-step-summary]");
	assert.deepEqual([shown?.dataset.hubStepSummary, shown?.textContent, more.length], ["design", summary, 0]);
});

const EVERY_VIEW: readonly WorkHubRoute[] = [
	{ view: "overview" },
	{ view: "board" },
	{ view: "timeline" },
	{ view: "projects" },
	{ view: "project", projectId: PROJECT, tab: "knowledge" },
	{ view: "devflow", runId: null },
	{ view: "handoff" },
];
const NEW_CHAT = homePath([], CodingApp);
const address = () => location.pathname + location.search;
const wayBack = (name: string) =>
	[...document.querySelectorAll<HTMLAnchorElement>("nav a")].find(
		(link) => (link.ariaLabel ?? link.textContent) === name,
	);

for (const [language, name] of [
	["en", "Back to chat"],
	["ja", "チャットに戻る"],
] as const) {
	it(`T092 every view opened by its address leads to the coding app's start (${language})`, async () => {
		for (const route of EVERY_VIEW) {
			await opened(waiting, { language, route });
			await waitFor(() => assert.equal(wayBack(name)?.getAttribute("href"), NEW_CHAT, route.view), SOON);
			await closed();
		}
	});
}

it("T093 the way back goes to the chat in one press, without loading the page again", async () => {
	const page = await opened(waiting, { route: { view: "board" } });
	await waitFor(() => assert.equal(wayBack("Back to chat") !== undefined, true), SOON);
	const before = page.log.moves.length;
	wayBack("Back to chat")?.click();
	await waitFor(() => assert.equal(address(), NEW_CHAT), SOON);
	assert.deepEqual(page.log.moves.slice(before), [{ kind: "push", to: NEW_CHAT }]);
});
