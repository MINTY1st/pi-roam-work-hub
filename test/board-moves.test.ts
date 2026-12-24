import assert from "node:assert/strict";
import { test } from "node:test";
import {
	adjacentColumn,
	dropColumnOf,
	neighbourOf,
	type Position,
	steppedPriority,
} from "../src/domain/board-moves.ts";
import { TASK_COLUMNS, TASK_PRIORITIES } from "../src/own.ts";
import { aTask, task } from "./hub-data.ts";

const shown: Position[] = [
	{ taskId: task("one"), column: "backlog", lane: "first" },
	{ taskId: task("two"), column: "backlog", lane: "first" },
	{ taskId: task("three"), column: "review", lane: "first" },
	{ taskId: task("four"), column: "done", lane: "first" },
	{ taskId: task("five"), column: "backlog", lane: "second" },
];

test("T193 next and previous follow document order without wrapping", () => {
	assert.equal(neighbourOf(shown, null, "next"), "one");
	assert.equal(neighbourOf(shown, null, "previous"), "five");
	assert.equal(neighbourOf(shown, task("two"), "next"), "three");
	assert.equal(neighbourOf(shown, task("five"), "previous"), "four");
	assert.equal(neighbourOf(shown, task("one"), "previous"), undefined);
	assert.equal(neighbourOf(shown, task("five"), "next"), undefined);
	for (const step of ["next", "previous"] as const) assert.equal(neighbourOf([], null, step), undefined);
});

test("T194 arrows stay in the lane, skipping empty columns and clamping the row", () => {
	assert.equal(neighbourOf(shown, task("one"), "down"), "two");
	assert.equal(neighbourOf(shown, task("two"), "up"), "one");
	assert.equal(neighbourOf(shown, task("two"), "down"), undefined);
	assert.equal(neighbourOf(shown, task("five"), "up"), undefined);
	assert.equal(neighbourOf(shown, task("two"), "right"), "three");
	assert.equal(neighbourOf(shown, task("three"), "left"), "one");
	assert.equal(neighbourOf(shown, task("four"), "right"), undefined);
	assert.equal(neighbourOf(shown, task("five"), "right"), undefined);
	const expanded = [...shown, { taskId: task("six"), lane: "first", column: "review" } as const];
	assert.equal(neighbourOf(expanded, task("two"), "right"), "six");
	assert.equal(neighbourOf(expanded, task("six"), "left"), "two");
});

test("T195 columns stop at the edges but priorities wrap both ways", () => {
	assert.deepEqual(
		TASK_COLUMNS.map((column) => adjacentColumn(column, 1)),
		["in_progress", "review", "done", undefined],
	);
	assert.deepEqual(
		TASK_COLUMNS.map((column) => adjacentColumn(column, -1)),
		[undefined, "backlog", "in_progress", "review"],
	);
	assert.deepEqual(
		TASK_PRIORITIES.map((priority) => steppedPriority(priority, 1)),
		["medium", "high", "urgent", "low"],
	);
	assert.deepEqual(
		TASK_PRIORITIES.map((priority) => steppedPriority(priority, -1)),
		["urgent", "low", "medium", "high"],
	);
});

test("T196 a drop changes columns only within the project or on the flat board", () => {
	const card = aTask("one");
	for (const lane of [card.projectId, null]) {
		assert.equal(dropColumnOf(card, { column: "review", lane }), "review");
		assert.equal(dropColumnOf(card, { column: card.column, lane }), undefined);
	}
	assert.equal(dropColumnOf(card, { column: "review", lane: "second" }), undefined);
	assert.equal(dropColumnOf(card, null), undefined);
});
