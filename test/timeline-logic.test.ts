import assert from "node:assert/strict";
import { test } from "node:test";
import type { ProjectId, TaskId } from "../src/contract.ts";
import { buildTimelineModel } from "../src/domain/timeline-logic.ts";
import type { Task } from "../src/own.ts";

const task = (
	id: string,
	startDate: string | null,
	dueDate: string | null,
	column: Task["column"] = "backlog",
): Task => ({
	taskId: id as TaskId,
	projectId: "project" as ProjectId,
	title: id,
	description: "",
	column,
	priority: "medium",
	order: 0,
	sessionId: null,
	startDate,
	dueDate,
	tags: [],
	createdAtMs: 0,
	updatedAtMs: 0,
});

test("T016 tasks with dates get a place, a width and marks; the others are set apart", () => {
	const model = buildTimelineModel(
		[
			task("late", "2026-03-06", "2026-03-10"),
			task("none", null, null),
			task("first", "2026-03-01", "2026-03-05", "done"),
			task("point", null, "2026-03-03"),
			task("begins", "2026-03-10", null),
			task("day", "2026-03-04", "2026-03-04"),
		],
		"2026-03-04",
	);
	assert.deepEqual([model.firstDay, model.lastDay, model.dayCount], ["2026-03-01", "2026-03-10", 10]);
	assert.equal(model.todayPercent, 30);
	assert.deepEqual(
		model.items.map(({ task: { title }, startPercent, widthPercent, isMilestone, isOverdue }) => [
			title,
			startPercent,
			widthPercent,
			isMilestone,
			isOverdue,
		]),
		[
			["first", 0, 50, false, false],
			["point", 20, 10, true, true],
			["day", 30, 10, true, false],
			["late", 50, 50, false, false],
			["begins", 90, 10, true, false],
		],
	);
	assert.deepEqual(
		model.unscheduled.map(({ title }) => title),
		["none"],
	);
	const week = buildTimelineModel([task("one", "2026-02-27", "2026-02-27", "done")], "2027-01-01");
	assert.deepEqual([week.firstDay, week.lastDay, week.dayCount], ["2026-02-27", "2026-03-05", 7]);
	assert.equal(week.items[0]?.isOverdue, false, "what is done is not overdue");
	assert.equal(week.todayPercent, null);
	const empty = buildTimelineModel([task("none", null, null)], "2026-03-04");
	assert.deepEqual([empty.items, empty.dayCount, empty.firstDay], [[], 7, "2026-03-04"]);
});
