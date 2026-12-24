// What the board shows of projects and tasks beside their own data: colours, keys, lanes and progress.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { DevflowRunId, ProjectId, TaskId } from "../src/contract.ts";
import {
	byAge,
	defaultSelectedStage,
	groupTasksByProject,
	issueKeysOf,
	latestRunForTask,
	projectProgressOf,
	projectTone,
} from "../src/domain/board-logic.ts";
import type { DevflowRun } from "../src/own.ts";
import { aProject, aRun, aTask, task } from "./hub-data.ts";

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

it("T096 a task's key is its number in its project, by its age, and stays when the task moves", () => {
	const projects = [
		aProject({ projectId: project("short"), briefId: "ABC-01" }),
		aProject({ projectId: project("long"), briefId: "20261224-work-hub" }),
		aProject({ projectId: project("none") }),
	];
	const tasks = [
		aTask("late", { projectId: project("short"), createdAtMs: 3 }),
		aTask("b", { projectId: project("short"), createdAtMs: 2 }),
		aTask("a", { projectId: project("short"), createdAtMs: 2 }),
		aTask("long", { projectId: project("long") }),
		aTask("none", { projectId: project("none") }),
	];
	const keys = issueKeysOf(tasks, projects);
	assert.deepEqual(Object.fromEntries(keys), {
		a: "ABC-01 #1",
		b: "ABC-01 #2",
		late: "ABC-01 #3",
		long: "20261224 #1",
		none: "TASK-1",
	});
	const moved = tasks.toReversed().map((one, index) => ({ ...one, column: "done" as const, order: index }));
	for (const [taskId, key] of keys) assert.equal(issueKeysOf(moved, projects).get(taskId), key);
	assert.equal(issueKeysOf([aTask("lost", { projectId: project("gone") })], projects).get(task("lost")), "TASK-1");
});

it("T097 the lanes: projects by status, none without tasks, and each lane's tasks in their order", () => {
	const statuses = ["archived", "completed", "paused", "active"] as const;
	const projects = [
		...statuses.map((status) => aProject({ projectId: project(status), status })),
		aProject({ projectId: project("empty") }),
	];
	const tasks = statuses.flatMap((status) => [
		aTask(`${status}-2`, { projectId: project(status), order: 2 }),
		aTask(`${status}-1`, { projectId: project(status), order: 1 }),
	]);
	const lanes = groupTasksByProject(tasks, projects);
	assert.deepEqual(
		lanes.map((lane) => [lane.project.projectId, lane.tasks.map(({ taskId }) => taskId)]),
		[
			["active", ["active-1", "active-2"]],
			["paused", ["paused-1", "paused-2"]],
			["completed", ["completed-1", "completed-2"]],
			["archived", ["archived-1", "archived-2"]],
		],
	);
	assert.deepEqual(groupTasksByProject([], projects), []);
});

it("T098 a project's progress in numbers, 0 without tasks", () => {
	const mine = project("mine");
	const columns = ["done", "backlog", "review"] as const;
	const tasks = [
		...columns.map((column) => aTask(column, { projectId: mine, column })),
		aTask("other", { projectId: project("other"), column: "done" }),
	];
	assert.deepEqual(projectProgressOf(tasks, mine), { done: 1, open: 2, total: 3, percent: 33 });
	assert.deepEqual(projectProgressOf(tasks, project("other")), { done: 1, open: 0, total: 1, percent: 100 });
	assert.deepEqual(projectProgressOf(tasks, project("none")), { done: 0, open: 0, total: 0, percent: 0 });
});

it("T098 a run's card starts at its current stage, or at the first when its stages lack that one", () => {
	assert.equal(defaultSelectedStage(aRun({ currentStage: "verify" })), "verify");
	assert.equal(defaultSelectedStage(aRun({ currentStage: "draft" })), "design");
	assert.equal(defaultSelectedStage(aRun({ currentStage: "draft", stages: [] })), "draft");
});

it("T114 two tasks of one moment and one ID are of the same age", () => {
	const one = aTask("one", { createdAtMs: 5 });
	assert.equal(byAge(one, { ...one }), 0);
	assert.ok(byAge(one, aTask("two", { createdAtMs: 5 })) < 0);
	assert.ok(byAge(aTask("two", { createdAtMs: 5 }), one) > 0);
	assert.ok(byAge(one, aTask("a", { createdAtMs: 6 })) < 0);
});

it("T114 a task's run is its latest managed one, else its latest manual one, whatever the order they come in", () => {
	const one = task("one");
	const at = (id: string, createdAtMs: number, managed = false, taskId: TaskId | null = one) =>
		aRun({ runId: id as DevflowRunId, createdAtMs, managed, taskId });
	const found = (runs: readonly DevflowRun[]) => {
		const id = latestRunForTask(runs, one)?.runId;
		assert.equal(latestRunForTask(runs.toReversed(), one)?.runId, id);
		return id;
	};
	assert.equal(found([]), undefined);
	assert.equal(found([at("other", 9, true, task("two")), at("none", 9, true, null)]), undefined);
	assert.equal(found([at("a", 1), at("b", 2)]), "b");
	assert.equal(found([at("a", 1, true), at("b", 5)]), "a");
	assert.equal(found([at("a", 3, true), at("b", 3, true)]), "b");
});
