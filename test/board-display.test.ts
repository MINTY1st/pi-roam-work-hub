import assert from "node:assert/strict";
import { it } from "node:test";
import { DEFAULT_DISPLAY, shownColumns, sortedTasks, type TaskSort } from "../src/domain/board-display.ts";
import { TASK_COLUMNS } from "../src/own.ts";
import { aTask } from "./hub-data.ts";

it("T197 sorts a copy by order, descending priority or earliest due date, breaking ties by order", () => {
	const tasks = [
		aTask("later", { order: 4, priority: "medium", dueDate: "2026-03-04" }),
		aTask("first", { order: 3, priority: "urgent", dueDate: "2026-02-02" }),
		aTask("no-date", { order: 2, priority: "high" }),
		aTask("low", { order: 1, priority: "low", dueDate: "2026-02-02" }),
		aTask("high", { order: 0, priority: "high" }),
	];
	const original = [...tasks];
	const ids = (sort: TaskSort) => sortedTasks(tasks, sort).map(({ taskId }) => taskId);
	assert.deepEqual(ids("manual"), ["high", "low", "no-date", "first", "later"]);
	assert.deepEqual(ids("priority"), ["first", "high", "no-date", "later", "low"]);
	assert.deepEqual(ids("due"), ["low", "first", "later", "high", "no-date"]);
	assert.deepEqual(tasks, original);
});

it("T198 only hides unused columns on request, and restores drop targets while dragging", () => {
	const tasks = [aTask("first", { column: "done" }), aTask("second")];
	assert.deepEqual(shownColumns(TASK_COLUMNS, tasks, false, false), TASK_COLUMNS);
	assert.deepEqual(shownColumns(TASK_COLUMNS, tasks, true, false), ["backlog", "done"]);
	assert.deepEqual(shownColumns(TASK_COLUMNS, tasks, true, true), TASK_COLUMNS);
	assert.deepEqual(DEFAULT_DISPLAY, {
		sort: "manual",
		showsPriority: true,
		showsDue: true,
		showsTags: false,
		hidesEmptyColumns: false,
	});
});
