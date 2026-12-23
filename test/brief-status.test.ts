// What a brief's ID tells of its project: that one project or none, in short, and nothing it should keep to itself.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { DevflowRunId, ProjectId } from "../src/contract.ts";
import { statusOf } from "../src/domain/brief-status.ts";
import { applyProgress, decideGate, firstStages } from "../src/domain/devflow-logic.ts";
import type { DevflowRun } from "../src/own.ts";
import { aHub, aProject, aRun, aTask } from "./hub-data.ts";

const OTHER = "project-2" as ProjectId;

test("T083 a brief's ID finds the one project that has exactly it, and else says no more than that", () => {
	const hub = aHub({
		projects: [
			aProject({ projectId: OTHER, briefId: "ABC-011", title: "Other" }),
			aProject({ briefId: "ABC-01", status: "paused", updatedAtMs: 7 }),
			aProject({ projectId: "project-3" as ProjectId }),
		],
	});
	const found = statusOf(hub, { briefId: "ABC-01" });
	assert.deepEqual(found, {
		version: 1,
		kind: "found",
		briefId: "ABC-01",
		project: { projectId: "project-1", title: "Search revamp", status: "paused", updatedAtMs: 7 },
		tasks: { backlog: 0, in_progress: 0, review: 0, done: 0 },
		runsTotal: 0,
		runs: [],
	});
	for (const briefId of ["abc-01", "ABC-0", "ABC", "BC-01", "ABC-0111", "ABC-02", "null"])
		assert.deepEqual(statusOf(hub, { briefId }), { version: 1, kind: "not-found", briefId }, briefId);
});

test("T084 a status counts the tasks, and keeps the project's knowledge, its tasks and its session to itself", () => {
	const texts = { title: "SECRET", description: "SECRET", tags: ["SECRET"], sessionId: "SECRET" };
	const project = aProject({
		briefId: "ABC-01",
		summary: "SECRET",
		background: "SECRET",
		specs: [{ specId: "SECRET", title: "SECRET", detail: "SECRET" }],
		adrs: [
			{
				adrId: "SECRET",
				title: "SECRET",
				status: "accepted",
				context: "SECRET",
				decision: "SECRET",
				rationale: "SECRET",
				alternatives: "SECRET",
				updatedAtMs: 1,
			},
		],
		diagram: {
			title: "SECRET",
			direction: "lr",
			nodes: [{ id: "SECRET", label: "SECRET", subtitle: "SECRET", kind: "actor" }],
			edges: [],
		},
	});
	const tasks = [
		...(["backlog", "backlog", "backlog", "in_progress", "in_progress", "done"] as const).map((column, index) =>
			aTask(`SECRET-${index}`, { ...texts, column }),
		),
		aTask("other", { projectId: OTHER, column: "review" }),
	];
	const run = aRun({ sessionId: "SECRET", taskId: "SECRET" });
	const hub = aHub({ projects: [project, aProject({ projectId: OTHER })], tasks, devflows: [run] });
	const status = statusOf(hub, { briefId: "ABC-01" });
	assert.ok(status.kind === "found");
	assert.deepEqual(status.tasks, { backlog: 3, in_progress: 2, review: 0, done: 1 });
	assert.equal(status.runs.length, 1);
	assert.doesNotMatch(JSON.stringify(status), /SECRET|session|taskId|background|specs|adrs|diagram/);
});

/** The status of the only run of a brief's project. */
function runStatus(run: DevflowRun) {
	const status = statusOf(aHub({ projects: [aProject({ briefId: "ABC-01" })], devflows: [run] }), {
		briefId: "ABC-01",
	});
	assert.ok(status.kind === "found");
	return status.runs[0];
}

const worked = (run: DevflowRun | string): DevflowRun =>
	typeof run === "string" ? assert.fail(`the run was refused: ${run}`) : run;

test("T085 a run's status tells its stages, its gate and the last decision there, at every turn", () => {
	const links = { branch: "feature/search", prUrl: "https://example.com/pull/1", updatedAtMs: 7 };
	const start = aRun({ ...links, preset: "simple", currentStage: "draft", stages: firstStages("simple") });
	const reported = { stageSummary: "One\nTwo", testsPassed: 3, testsTotal: 4, mustFixCount: 1 };
	const waiting = worked(applyProgress(start, { ...reported, gateStatus: "awaiting_approval" }));
	const [review, done] = (["review", "done"] as const).map((stage) => ({ stage, status: "pending", summary: "" }));
	assert.deepEqual(runStatus(waiting), {
		runId: "run-1",
		title: "Index rebuild",
		preset: "simple",
		currentStage: "draft",
		gateStatus: "awaiting_approval",
		stages: [{ stage: "draft", status: "active", summary: "One\nTwo" }, review, done],
		tests: { passed: 3, total: 4 },
		mustFixCount: 1,
		branch: "feature/search",
		prUrl: "https://example.com/pull/1",
		lastDecision: null,
		updatedAtMs: 7,
	});

	const returned = worked(decideGate(waiting, { stage: "draft", action: "request_changes", note: "Shorter" }, 8));
	const told = (run: DevflowRun) => {
		const status = runStatus(run);
		return [
			status?.currentStage,
			status?.gateStatus,
			status?.stages.map((stage) => stage.status),
			status?.lastDecision,
		];
	};
	assert.deepEqual(told(returned), [
		"draft",
		"changes_requested",
		["changes_requested", "pending", "pending"],
		{ action: "request_changes", stage: "draft", note: "Shorter", atMs: 8 },
	]);

	const approve = (run: DevflowRun, atMs: number): DevflowRun => {
		const asked = worked(applyProgress(run, { gateStatus: "awaiting_approval", mustFixCount: 0 }));
		return worked(decideGate(asked, { stage: asked.currentStage, action: "approve", note: "" }, atMs));
	};
	const approved = approve(returned, 9);
	assert.deepEqual(told(approved), [
		"review",
		"approved",
		["passed", "active", "pending"],
		{ action: "approve", stage: "draft", note: "", atMs: 9 },
	]);
	assert.deepEqual(told(approve(approve(approved, 10), 11)), [
		"done",
		"completed",
		["passed", "passed", "passed"],
		{ action: "approve", stage: "done", note: "", atMs: 11 },
	]);
});

test("T086 a status shows the five runs that changed last, newest first, and how many there are", () => {
	const runs = [3, 1, 6, 2, 5, 4].map((updatedAtMs) =>
		aRun({ runId: `run-${updatedAtMs}` as DevflowRunId, updatedAtMs }),
	);
	const others = aRun({ projectId: OTHER, updatedAtMs: 9 });
	const ofRuns = (devflows: DevflowRun[]) => {
		const hub = aHub({ projects: [aProject({ briefId: "ABC-01" })], devflows });
		const status = statusOf(hub, { briefId: "ABC-01" });
		assert.ok(status.kind === "found");
		return [status.runsTotal, status.runs.map(({ runId }) => runId)];
	};
	assert.deepEqual(ofRuns([others, ...runs]), [6, ["run-6", "run-5", "run-4", "run-3", "run-2"]]);
	assert.deepEqual(ofRuns([others]), [0, []]);
});
