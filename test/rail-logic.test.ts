// The runs beside the coding rail's sessions.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { DevflowRunId } from "../src/contract.ts";
import { railRunsOf } from "../src/domain/rail-logic.ts";
import type { DevflowRun } from "../src/own.ts";
import { aRun } from "./hub-data.ts";

const run = (id: string, more: Partial<DevflowRun> = {}) => aRun({ runId: id as DevflowRunId, ...more });

it("T199 the rail takes the five most pressing runs that are not over, and counts the rest", () => {
	const devflows = [
		run("running"),
		run("over", { gateStatus: "completed" }),
		run("stopped", { managed: true, executionState: "stopped" }),
		run("failed", { managed: true, executionState: "failed" }),
		run("sent-back", { gateStatus: "changes_requested" }),
		run("waiting", { gateStatus: "awaiting_approval" }),
	];
	const shown = railRunsOf({ tasks: [], devflows });
	assert.deepEqual(
		shown.rows.map((row) => row.run.runId),
		["waiting", "sent-back", "failed", "running"],
	);
	assert.equal(shown.more, 0);
	const many = Array.from({ length: 8 }, (_, index) => run(`run-${index}`));
	const cut = railRunsOf({ tasks: [], devflows: many });
	assert.deepEqual([cut.rows.length, cut.more], [5, 3]);
	assert.deepEqual(railRunsOf({ tasks: [], devflows: [] }), { rows: [], more: 0 });
});
