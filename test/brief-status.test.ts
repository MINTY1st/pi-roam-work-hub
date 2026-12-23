// What a brief's ID tells of its project: that one project or none, in short, and nothing it should keep to itself.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { ProjectId } from "../src/contract.ts";
import { statusOf } from "../src/domain/brief-status.ts";
import { aHub, aProject } from "./hub-data.ts";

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
