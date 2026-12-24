// What the board shows of its tasks, and in which order.
import assert from "node:assert/strict";
import { it } from "node:test";
import { DEFAULT_DISPLAY, shownColumns, sortedTasks } from "../src/domain/board-display.ts";
import { TASK_COLUMNS } from "../src/own.ts";
import { aTask } from "./hub-data.ts";

it("T197 tasks stand in the board's order, by priority or by due date, and the board's order decides a tie", () => {
	const tasks = [
		aTask("low", { order: 0, priority: "low", dueDate: "2026-12-30" }),
		aTask("later", { order: 3, priority: "urgent" }),
		aTask("urgent", { order: 1, priority: "urgent", dueDate: "2026-12-30" }),
		aTask("high", { order: 2, priority: "high", dueDate: "2026-12-26" }),
		aTask("medium", { order: 4 }),
	];
	const given = structuredClone(tasks);
	const cases = [
		["manual", ["low", "urgent", "high", "later", "medium"]],
		["priority", ["urgent", "later", "high", "medium", "low"]],
		["due", ["high", "low", "urgent", "later", "medium"]],
	] as const;
	for (const [sort, order] of cases)
		assert.deepEqual(
			sortedTasks(tasks, sort).map(({ taskId }) => taskId),
			order,
			sort,
		);
	assert.deepEqual(tasks, given);
});

it("T198 empty columns are hidden only when asked, and never while a card is dragged", () => {
	const tasks = [aTask("a", { column: "done" }), aTask("b", { column: "in_progress" })];
	assert.deepEqual(shownColumns(TASK_COLUMNS, tasks, false, false), TASK_COLUMNS);
	assert.deepEqual(shownColumns(TASK_COLUMNS, tasks, true, false), ["in_progress", "done"]);
	assert.deepEqual(shownColumns(TASK_COLUMNS, tasks, true, true), TASK_COLUMNS);
	assert.deepEqual(DEFAULT_DISPLAY, {
		sort: "manual",
		showsPriority: true,
		showsDue: true,
		showsTags: false,
		hidesEmptyColumns: false,
	});
});
