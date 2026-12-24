import assert from "node:assert/strict";
import { it } from "node:test";
import { railRunsOf } from "../src/domain/rail-logic.ts";
import { aRun, aTask, task } from "./hub-data.ts";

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

it("T200 a rail link opens the run's own session or its task's, never malformed or missing sessions", () => {
	const taskId = task("linked");
	const tasks = [aTask(taskId, { sessionId: "task-session" }), aTask("bad", { sessionId: "../bad" })];
	const devflows = [
		aRun({ taskId, sessionId: "own-session" }),
		aRun({ taskId }),
		aRun({ taskId, sessionId: "not valid" }),
		aRun({ taskId: task("bad") }),
		aRun({ taskId: task("gone") }),
	];
	assert.deepEqual(
		railRunsOf({ tasks, devflows }).rows.map(({ sessionId }) => sessionId),
		["own-session", "task-session", null, null, null],
	);
});
