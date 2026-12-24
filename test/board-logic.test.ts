// What the board shows of projects and tasks beside their own data: colours, keys, lanes and progress.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { ProjectId } from "../src/contract.ts";
import { projectTone } from "../src/domain/board-logic.ts";

const project = (id: string) => id as ProjectId;

it("T095 a project's colour is one of six, always the same, and spread over the projects", () => {
	const ids = Array.from({ length: 60 }, (_, index) => project(`project-${index}`));
	const tones = ids.map(projectTone);
	assert.deepEqual([...new Set(tones)].toSorted(), [1, 2, 3, 4, 5, 6]);
	assert.deepEqual(ids.map(projectTone), tones);
	for (const id of ["", "x", "案件", "x".repeat(128)]) {
		const tone = projectTone(project(id));
		assert.ok(Number.isInteger(tone) && tone >= 1 && tone <= 6, id);
	}
});
