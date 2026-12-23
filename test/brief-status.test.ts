// What a brief's ID tells of its project: that one project or none, in short, and nothing it should keep to itself.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { ProjectId } from "../src/contract.ts";
import { statusOf } from "../src/domain/brief-status.ts";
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
