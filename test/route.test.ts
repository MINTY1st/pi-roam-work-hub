import assert from "node:assert/strict";
import { test } from "node:test";
import type { DevflowRunId, ProjectId } from "../src/contract.ts";
import { type WorkHubRoute, workHubRoute } from "../src/web/work-hub-route.ts";

const projectId = "0192f0c1-7a2b" as ProjectId;
const runId = "0192f0c1-9999" as DevflowRunId;

test("T017 T115 each place in the hub has one address, which reads back as the same place", () => {
	const places: [WorkHubRoute, string[]][] = [
		[{ view: "board" }, []],
		[{ view: "board", handoff: true }, ["handoff"]],
		[{ view: "projects" }, ["projects"]],
		[{ view: "project", projectId, tab: "knowledge" }, ["projects", projectId]],
		[{ view: "project", projectId, tab: "adr" }, ["projects", projectId, "adr"]],
		[{ view: "project", projectId, tab: "tasks" }, ["projects", projectId, "tasks"]],
		[{ view: "project", projectId, tab: "devflow" }, ["projects", projectId, "devflow"]],
		[{ view: "devflow", runId: null }, ["devflow"]],
		[{ view: "devflow", runId }, ["devflow", runId]],
	];
	for (const [route, segments] of places) {
		assert.deepEqual(workHubRoute.format(route), segments);
		assert.deepEqual(workHubRoute.parse(segments), { value: route, inner: [] });
	}
});

test("T018 T115 an address the hub does not write is refused", () => {
	const refused = [
		["unknown"],
		[""],
		["overview"],
		["board"],
		["timeline"],
		["projects", projectId, "diagram"],
		["handoff", "x"],
		["projects", projectId, "settings"],
		["projects", projectId, "knowledge"],
		["projects", projectId, "adr", "more"],
		["projects", ".."],
		["projects", "../etc"],
		["projects", "a/b"],
		["projects", "a%2Fb"],
		["projects", ""],
		["projects", "a\\b", "adr"],
		["devflow", ".."],
		["devflow", runId, "extra"],
		["devflow", "<script>"],
	];
	for (const segments of refused) assert.equal(workHubRoute.parse(segments), undefined, segments.join("|"));
});
