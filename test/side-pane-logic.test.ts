// What the pane beside a chat shows of the hub, and its part of the address.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { DevflowRunId, ProjectId } from "../src/contract.ts";
import {
	effectiveScopeOf,
	filterForSidePane,
	fullRouteForSideTab,
	initialSideColumn,
	SIDE_PANE_SCOPES,
	SIDE_PANE_TABS,
	sessionLinksOf,
} from "../src/domain/side-pane-logic.ts";
import { type SidePaneRoute, sidePaneRoute } from "../src/web/side-pane-route.ts";
import { aProject, aRun, aTask, PROJECT } from "./hub-data.ts";

const SESSION = "session-1" as SessionId;
const project = (id: string) => id as ProjectId;
const run = (id: string) => id as DevflowRunId;
const awaiting = { gateStatus: "awaiting_approval" } as const;

const hub = {
	projects: [aProject(), aProject({ projectId: project("own-run") }), aProject({ projectId: project("other") })],
	tasks: [
		aTask("sibling"),
		aTask("linked", { sessionId: SESSION, order: 1 }),
		aTask("foreign", { projectId: project("other"), sessionId: "session-2" }),
	],
	devflows: [
		aRun({ runId: run("of-task"), taskId: "linked", ...awaiting }),
		aRun({ runId: run("of-session"), projectId: project("own-run"), sessionId: SESSION }),
		aRun({ runId: run("of-project"), ...awaiting }),
		aRun({ runId: run("foreign"), projectId: project("other"), taskId: "foreign", ...awaiting }),
	],
};

it("T140 finds a session's tasks, their runs and its own, the projects of both and what waits there", () => {
	const links = sessionLinksOf(hub, SESSION);
	assert.deepEqual([...links.taskIds], ["linked"]);
	assert.deepEqual([...links.runIds], ["of-task", "of-session"]);
	assert.deepEqual([...links.projectIds], [PROJECT, "own-run"]);
	assert.deepEqual([links.hasLinked, links.linkedApprovalsCount, links.totalLinkedCount], [true, 2, 3]);
	const none = sessionLinksOf(hub, "session-3" as SessionId);
	assert.deepEqual([none.hasLinked, none.projectIds.size, none.linkedApprovalsCount], [false, 0, 0]);
});

it("T141 each view of the pane has one address, which reads back as the same view", () => {
	const places: [SidePaneRoute, string[]][] = [
		[{ tab: "board" }, []],
		[{ tab: "projects" }, ["projects"]],
		[{ tab: "gates" }, ["gates"]],
		...SIDE_PANE_TABS.flatMap((tab) =>
			SIDE_PANE_SCOPES.map((scope): [SidePaneRoute, string[]] => [{ tab, scope }, [tab, scope]]),
		),
	];
	for (const [route, segments] of places) {
		assert.deepEqual(sidePaneRoute.format(route), segments);
		assert.deepEqual(sidePaneRoute.parse(segments), { value: route, inner: [] });
	}
});

it("T141 refuses an address that the pane does not write", () => {
	const refused = [["board"], ["unknown"], [""], ["gates", "mine"], ["session"], ["projects", ""], ["x", "all"]];
	for (const segments of [...refused, ["board", "all", "more"]])
		assert.equal(sidePaneRoute.parse(segments), undefined, segments.join("|"));
});

it("T140 shows a session its projects' items, its own tasks first, and with all of the hub nothing less", () => {
	const links = sessionLinksOf(hub, SESSION);
	const own = filterForSidePane(hub, links, "session");
	assert.deepEqual(
		own.projects.map(({ projectId }) => projectId),
		[PROJECT, "own-run"],
	);
	assert.deepEqual(
		own.tasks.map(({ taskId }) => taskId),
		["linked", "sibling"],
	);
	assert.deepEqual(
		own.devflows.map(({ runId }) => runId),
		["of-task", "of-session", "of-project"],
	);
	assert.equal(filterForSidePane(hub, links, "all"), hub);
});

it("T140 starts with the session's items only where it has some, and keeps to what was chosen", () => {
	assert.equal(effectiveScopeOf(undefined, true), "session");
	assert.equal(effectiveScopeOf(undefined, false), "all");
	assert.equal(effectiveScopeOf("all", true), "all");
	assert.equal(effectiveScopeOf("session", false), "session");
});

it("T140 opens the first column with tasks: under way, to review, to do, done", () => {
	const tasksIn = (...columns: Parameters<typeof initialSideColumn>[0][number]["column"][]) =>
		columns.map((column) => ({ column }));
	assert.equal(initialSideColumn(tasksIn("done", "backlog", "review", "in_progress")), "in_progress");
	assert.equal(initialSideColumn(tasksIn("done", "backlog", "review")), "review");
	assert.equal(initialSideColumn(tasksIn("done", "backlog")), "backlog");
	assert.equal(initialSideColumn(tasksIn("done")), "done");
	assert.equal(initialSideColumn([]), "in_progress");
});

it("T140 leads from each view to the same one in full", () => {
	assert.deepEqual(fullRouteForSideTab("board"), { view: "board" });
	assert.deepEqual(fullRouteForSideTab("projects"), { view: "projects" });
	assert.deepEqual(fullRouteForSideTab("projects", PROJECT), {
		view: "project",
		projectId: PROJECT,
		tab: "knowledge",
	});
	assert.deepEqual(fullRouteForSideTab("gates", PROJECT), { view: "devflow", runId: null });
});
