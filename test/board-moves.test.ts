import assert from "node:assert/strict";
import { test } from "node:test";
import { neighbourOf, type Position } from "../src/domain/board-moves.ts";
import { task } from "./hub-data.ts";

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
