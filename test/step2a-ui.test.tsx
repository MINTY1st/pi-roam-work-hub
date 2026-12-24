// The hub's three views on stand-ins: the way between them, and the brief intake that opens over them.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import type { ProjectId } from "../src/contract.ts";
import { hubPath } from "../src/web/hub-kit.tsx";
import type { WorkHubRoute } from "../src/web/work-hub-route.ts";
import { aHub, aProject, aRun, aTask, closed, has, hub, hubCalls, opened, PROJECT, shows } from "./web-kit.tsx";

afterEach(closed);

const SOON = { timeout: 5000 };
const one = (selector: string) => document.querySelector<HTMLElement>(selector);
const textsOf = (selector: string) =>
	[...document.querySelectorAll<HTMLElement>(selector)].map(({ textContent }) => textContent?.trim());
const address = () => location.pathname + location.search;
const INTAKE = '[data-hub-drawer="handoff"]';

const SHELL = {
	en: {
		views: ["Board", "Projects", "Approvals 1"],
		back: "Back to chat",
		jump: "Jump to a project",
		tabs: ["Settled specs", "Decision log", "Tasks", "Pipelines"],
		strip: "1 approval waiting",
		inbox: "Approval inbox",
	},
	ja: {
		views: ["カンバン", "案件", "承認待ち 1"],
		back: "チャットに戻る",
		jump: "案件へ移動",
		tabs: ["確定仕様", "判断ログ", "タスク", "パイプライン"],
		strip: "承認待ち 1 件",
		inbox: "承認待ち受信箱",
	},
} as const;

for (const language of ["en", "ja"] as const) {
	const words = SHELL[language];
	const waiting = aHub({
		projects: [aProject()],
		tasks: [aTask("one")],
		devflows: [aRun({ gateStatus: "awaiting_approval" })],
	});

	it(`T130 the hub starts at its board in lanes, with two more views beside it (${language})`, async () => {
		const page = await opened(waiting, { language });
		await waitFor(() => assert.equal(textsOf("main h1")[0], words.views[0]), SOON);
		assert.deepEqual(textsOf("nav a"), [words.back, ...words.views]);
		assert.equal(one('nav a[aria-current="page"]')?.textContent, words.views[0]);
		assert.ok(page.screen.getByRole("combobox", { name: words.jump }));
		assert.equal(has(`[data-hub-swimlane="${PROJECT}"] [data-hub-task="one"]`), true);
		const strip = one("main [data-hub-attention-strip]");
		assert.ok(strip?.textContent?.includes(words.strip), strip?.textContent ?? "no strip");
		strip?.querySelector("a")?.click();
		await waitFor(() => assert.equal(textsOf("main h1")[0], words.inbox), SOON);
		hub.set(aHub({ projects: [aProject()], tasks: [aTask("one")] }));
		await waitFor(() => assert.equal(has("nav [data-hub-approvals]"), false), SOON);
	});

	it(`T130 a project has four parts (${language})`, async () => {
		await opened(waiting, { language, route: { view: "project", projectId: PROJECT, tab: "knowledge" } });
		await waitFor(() => assert.deepEqual(textsOf("main nav a"), words.tabs), SOON);
	});
}

it("T130 a board without anything to decide has no strip", async () => {
	await opened(aHub({ projects: [aProject()], tasks: [aTask("one")], devflows: [aRun()] }));
	await waitFor(() => assert.equal(shows("Task one"), true), SOON);
	assert.equal(has("[data-hub-attention-strip]"), false);
});

const OTHER = "project-2" as ProjectId;
const OPENERS: readonly (readonly [string, boolean, WorkHubRoute])[] = [
	["the board", true, { view: "board" }],
	["the projects", true, { view: "projects" }],
	["an empty board", false, { view: "board" }],
	["an empty list of projects", false, { view: "projects" }],
];

for (const [place, hasProject, route] of OPENERS) {
	it(`T131 ${place} opens the brief intake in a drawer, which closes where it was opened`, async () => {
		const page = await opened(aHub({ projects: hasProject ? [aProject()] : [] }), { route });
		const [button] = await page.screen.findAllByRole("button", { name: "Brief intake" });
		fireEvent.click(button ?? document.body);
		await waitFor(() => assert.equal(has(INTAKE), true), SOON);
		assert.equal(address(), hubPath(route));
		fireEvent.click(within(one(INTAKE) ?? document.body).getByRole("button", { name: "Close" }));
		await waitFor(() => assert.equal(has(INTAKE), false), SOON);
		assert.equal(address(), hubPath(route));
	});
}

it("T131 the intake's own address opens it over the board, and closing it leads to the board's", async () => {
	const page = await opened(aHub({ projects: [aProject()] }), { route: { view: "board", handoff: true } });
	await waitFor(() => assert.equal(has(INTAKE), true), SOON);
	fireEvent.click(within(one(INTAKE) ?? document.body).getByRole("button", { name: "Close" }));
	await waitFor(() => assert.equal(has(INTAKE), false), SOON);
	assert.equal(address(), hubPath({ view: "board" }));
	assert.ok(page.screen.getByRole("heading", { level: 1, name: "Board" }));
});

for (const route of [{ view: "projects" }, { view: "board", handoff: true }] as const) {
	it(`T131 a brief sent from ${hubPath(route)} closes the drawer and shows its project's specs`, async () => {
		const page = await opened(aHub({ projects: [aProject()] }), {
			route,
			answers: () => ({ projectId: OTHER, taskIds: ["one"], runId: null }),
		});
		if (route.view === "projects") fireEvent.click(await page.screen.findByRole("button", { name: "Brief intake" }));
		await waitFor(() => assert.equal(has(`${INTAKE} form`), true), SOON);
		const drawer = within(one(INTAKE) ?? document.body);
		fireEvent.change(drawer.getByLabelText(/^Title/), { target: { value: "Beta" } });
		fireEvent.change(drawer.getByLabelText(/^Brief notes/), { target: { value: "- [ ] Build it" } });
		hub.set(aHub({ projects: [aProject(), aProject({ projectId: OTHER, title: "Beta" })] }));
		fireEvent.click(drawer.getByRole("button", { name: "Create project" }));
		await waitFor(() => assert.equal(has(INTAKE), false), SOON);
		assert.deepEqual(
			hubCalls(page).map(([method]) => method),
			["intakeHandoff"],
		);
		assert.equal(address(), hubPath({ view: "project", projectId: OTHER, tab: "knowledge" }));
		await waitFor(() => assert.equal(textsOf("main h1")[0], "Beta"), SOON);
	});
}
