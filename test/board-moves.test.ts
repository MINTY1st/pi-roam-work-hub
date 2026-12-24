// Where the board's keys and drops lead.
import assert from "node:assert/strict";
import { it } from "node:test";
import {
	adjacentColumn,
	dropColumnOf,
	neighbourOf,
	type Position,
	type Step,
	steppedPriority,
} from "../src/domain/board-moves.ts";
import { TASK_COLUMNS, type TaskColumn } from "../src/own.ts";
import { PROJECT, task } from "./hub-data.ts";

const at = (id: string, column: TaskColumn, lane = ""): Position => ({ taskId: task(id), column, lane });

it("T193 next and previous follow the page's order, stop at its ends, and start at one of them", () => {
	const shown = [at("a", "backlog"), at("b", "backlog"), at("c", "review")];
	const cases: readonly (readonly [string | null, Step, string | undefined])[] = [
		["a", "next", "b"],
		["b", "next", "c"],
		["c", "next", undefined],
		["c", "previous", "b"],
		["a", "previous", undefined],
		[null, "next", "a"],
		[null, "previous", "c"],
	];
	for (const [from, step, reached] of cases)
		assert.equal(neighbourOf(shown, from === null ? null : task(from), step), reached, `${from} ${step}`);
	for (const step of ["next", "previous", "up", "down", "left", "right"] as const)
		assert.equal(neighbourOf([], null, step), undefined, step);
});

it("T194 up and down stay in the column of a lane, left and right pass over empty columns at the same height", () => {
	const shown = [
		at("a1", "backlog", "one"),
		at("a2", "backlog", "one"),
		at("a3", "backlog", "one"),
		at("a4", "review", "one"),
		at("a5", "review", "one"),
		at("b1", "backlog", "two"),
		at("b2", "in_progress", "two"),
	];
	const cases = [
		["a1", "down", "a2"],
		["a2", "up", "a1"],
		["a3", "down", undefined],
		["b1", "up", undefined],
		["a2", "right", "a5"],
		["a3", "right", "a5"],
		["a5", "left", "a2"],
		["a4", "right", undefined],
		["a1", "left", undefined],
		["b1", "right", "b2"],
	] as const;
	for (const [from, step, reached] of cases)
		assert.equal(neighbourOf(shown, task(from), step), reached, `${from} ${step}`);
	for (const step of ["up", "down", "left", "right"] as const)
		assert.equal(neighbourOf(shown, null, step), undefined, step);
});

it("T195 the columns end at both sides, the priorities go round", () => {
	assert.deepEqual(
		TASK_COLUMNS.map((column) => adjacentColumn(column, -1)),
		[undefined, "backlog", "in_progress", "review"],
	);
	assert.deepEqual(
		TASK_COLUMNS.map((column) => adjacentColumn(column, 1)),
		["in_progress", "review", "done", undefined],
	);
	const priorities = ["low", "medium", "high", "urgent"] as const;
	assert.deepEqual(
		priorities.map((priority) => steppedPriority(priority, 1)),
		["medium", "high", "urgent", "low"],
	);
	assert.deepEqual(
		priorities.map((priority) => steppedPriority(priority, -1)),
		["urgent", "low", "medium", "high"],
	);
});

it("T196 a drop moves a task to another column of its own lane only", () => {
	const dragged = { column: "backlog", projectId: PROJECT } as const;
	const cases = [
		[{ column: "review", lane: PROJECT }, "review"],
		[{ column: "review", lane: null }, "review"],
		[{ column: "backlog", lane: PROJECT }, undefined],
		[{ column: "backlog", lane: null }, undefined],
		[{ column: "review", lane: "project-2" }, undefined],
		[null, undefined],
	] as const;
	for (const [over, column] of cases) assert.equal(dropColumnOf(dragged, over), column, JSON.stringify(over));
});
