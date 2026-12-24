// Every write of a task: what it says, its column and its place there, its session and its days.

import { eq, query, uuidv7 } from "@earendil-works/pi-roam/v1";
import type { ProjectId, TaskId } from "../contract.ts";
import { isDateRange, isIsoDate, isSessionId } from "../domain/domain.ts";
import { LIMITS, type Task, type TaskChange, type TaskColumn, type TaskDraft } from "../own.ts";
import {
	all,
	assertGood,
	assertRoom,
	assertStopped,
	projectNamed,
	refuse,
	titleOf,
	type Write,
} from "./project-writes.ts";
import { DevflowRunsTable, runOf, runRow, TasksTable, taskOf, taskRow } from "./tables.ts";

export function sessionProblem(sessionId: string | null | undefined): string | undefined {
	if (sessionId === null || sessionId === undefined || isSessionId(sessionId)) return undefined;
	return "a session id is 1 to 128 letters, digits, hyphens or underscores";
}

function datesProblem({ startDate, dueDate }: Pick<Task, "startDate" | "dueDate">): string | undefined {
	for (const day of [startDate, dueDate])
		if (day !== null && !isIsoDate(day)) return `"${day}" is no day: write it as YYYY-MM-DD`;
	return isDateRange(startDate, dueDate) ? undefined : "a task can't be due before it starts";
}

export async function allTasks({ transaction, tables }: Write): Promise<Task[]> {
	return (await all(transaction.rows(tables.tasks, query(TasksTable)))).map(taskOf);
}

const inOrder = (left: Task, right: Task) => left.order - right.order || left.taskId.localeCompare(right.taskId);

/** Writes `task` at `index` of its column (the end when undefined), and the others there whose place changed. */
export function placeTask({ transaction, tables }: Write, tasks: readonly Task[], task: Task, index?: number): void {
	const others = tasks.filter(({ taskId, column }) => column === task.column && taskId !== task.taskId).sort(inOrder);
	const column = others.toSpliced(index ?? others.length, 0, task);
	for (const [order, placed] of column.entries())
		if (placed === task || placed.order !== order) transaction.put(tables.tasks, taskRow({ ...placed, order }));
}

type NewTask = Omit<TaskDraft, "projectId">;

function taskFrom(projectId: ProjectId, draft: NewTask, order: number, atMs: number): Task {
	const task: Task = {
		description: "",
		column: "backlog",
		priority: "medium",
		sessionId: null,
		startDate: null,
		dueDate: null,
		tags: [],
		...draft,
		taskId: uuidv7() as TaskId,
		projectId,
		title: titleOf(draft.title),
		order,
		createdAtMs: atMs,
		updatedAtMs: atMs,
	};
	assertGood(sessionProblem(task.sessionId) ?? datesProblem(task));
	return task;
}

/** Adds tasks of one project, each at the end of its column. The project was checked. */
export async function addTasks(write: Write, projectId: ProjectId, drafts: readonly NewTask[]): Promise<TaskId[]> {
	const { transaction, tables, atMs } = write;
	const tasks = await allTasks(write);
	assertRoom(tasks.length + drafts.length - 1, LIMITS.tasks, "tasks");
	const next = new Map<TaskColumn, number>();
	for (const { column, order } of tasks) next.set(column, Math.max(next.get(column) ?? 0, order + 1));
	return drafts.map((draft) => {
		const column = draft.column ?? "backlog";
		const order = next.get(column) ?? 0;
		next.set(column, order + 1);
		const task = taskFrom(projectId, draft, order, atMs);
		transaction.put(tables.tasks, taskRow(task));
		return task.taskId;
	});
}

export async function createTask(write: Write, { projectId, ...draft }: TaskDraft): Promise<{ taskId: TaskId }> {
	await projectNamed(write, projectId);
	const [taskId] = await addTasks(write, projectId, [draft]);
	return taskId === undefined ? refuse("no task was made") : { taskId };
}

export async function taskNamed({ transaction, tables }: Write, taskId: TaskId): Promise<Task> {
	const row = await transaction.get(tables.tasks, { taskId });
	return row === undefined ? refuse(`there is no task ${taskId}`) : taskOf(row);
}

export async function updateTask(write: Write, { taskId, order, ...change }: TaskChange): Promise<null> {
	const old = await taskNamed(write, taskId);
	const task: Task = { ...old, ...change, title: titleOf(change.title ?? old.title), updatedAtMs: write.atMs };
	assertGood(sessionProblem(task.sessionId) ?? datesProblem(task));
	if (order === undefined && task.column === old.column) write.transaction.put(write.tables.tasks, taskRow(task));
	else placeTask(write, await allTasks(write), task, order);
	return null;
}

/** Removes a task; a run made for it stays, without it, but one that a provider works on keeps its task. */
export async function deleteTask(write: Write, { taskId }: { readonly taskId: TaskId }): Promise<null> {
	const { transaction, tables } = write;
	const ofTask = query(DevflowRunsTable).where((row) => eq(row.taskId, taskId));
	const runs = (await all(transaction.rows(tables.runs, ofTask))).map(runOf);
	assertStopped(runs);
	for (const run of runs) transaction.put(tables.runs, runRow({ ...run, taskId: null }));
	transaction.delete(tables.tasks, { taskId });
	return null;
}
