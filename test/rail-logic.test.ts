import assert from "node:assert/strict";
import { it } from "node:test";
import { railRunsOf } from "../src/domain/rail-logic.ts";
import { aRun } from "./hub-data.ts";

it("T199 the rail puts gates, changes and failures first, then fills five places with the newest active runs", () => {
	const waiting = aRun({ gateStatus: "awaiting_approval" });
	const returned = aRun({ gateStatus: "changes_requested" });
	const failed = aRun({ managed: true, executionState: "failed" });
	const finished = aRun({ gateStatus: "completed" });
	const stopped = aRun({ managed: true, executionState: "stopped" });
	const running = [1, 2, 3, 4].map((updatedAtMs) => aRun({ updatedAtMs }));
	const devflows = [...running, finished, stopped, failed, returned, waiting];
	const { rows, more } = railRunsOf({ tasks: [], devflows });
	assert.deepEqual(
		rows.map(({ run }) => run),
		[waiting, returned, failed, running[3], running[2]],
	);
	assert.equal(more, 2);
	for (const over of [[], [finished, stopped]])
		assert.deepEqual(railRunsOf({ tasks: [], devflows: over }), { rows: [], more: 0 });
});
