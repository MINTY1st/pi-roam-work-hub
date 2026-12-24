// Where the board's keys and drops lead.
import assert from "node:assert/strict";
import { it } from "node:test";
import { neighbourOf, type Position, type Step } from "../src/domain/board-moves.ts";
import type { TaskColumn } from "../src/own.ts";
import { task } from "./hub-data.ts";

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
