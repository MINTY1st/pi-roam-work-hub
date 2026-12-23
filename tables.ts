// The hub's three tables. A stored column carries no pattern and no bounds (the methods' arguments and `domain.ts` check
// what is written), so a changed rule needs no migration; a changed column needs a new version (`evolveTable`).

import {
	arr,
	int,
	json,
	opt,
	type PiRoamPrincipal,
	type PutRowOf,
	type RowOf,
	type StoreSelf,
	str,
	type TableDefinition,
	type TableOf,
} from "@earendil-works/pi-roam/v1";
import { DevflowRunId, ProjectId, TaskId } from "./contract.ts";
import {
	Adr,
	type DevflowRun,
	DevflowStage,
	Diagram,
	GateDecision,
	type GateStatus,
	type Project,
	type ProjectStatus,
	Spec,
	type StageKey,
	type Task,
	type TaskColumn,
	type TaskPriority,
} from "./own.ts";
import { workHubPlugin } from "./plugin.ts";

export const ProjectsTable = workHubPlugin.table("projects", {
	version: 1,
	columns: {
		projectId: ProjectId,
		title: str(),
		summary: str(),
		background: str(),
		status: str<ProjectStatus>(),
		specs: json(arr(Spec), { version: 1 }),
		adrs: json(arr(Adr), { version: 1 }),
		diagram: json(Diagram, { version: 1 }),
		createdAtMs: int(),
		updatedAtMs: int(),
	},
	key: ["projectId"],
});

export const TasksTable = workHubPlugin.table("tasks", {
	version: 1,
	columns: {
		taskId: TaskId,
		projectId: ProjectId,
		title: str(),
		description: str(),
		column: str<TaskColumn>(),
		priority: str<TaskPriority>(),
		order: int(),
		sessionId: opt(str()),
		startDate: opt(str()),
		dueDate: opt(str()),
		tags: json(arr(str()), { version: 1 }),
		createdAtMs: int(),
		updatedAtMs: int(),
	},
	key: ["taskId"],
});

export const DevflowRunsTable = workHubPlugin.table("devflow-runs", {
	version: 1,
	columns: {
		runId: DevflowRunId,
		projectId: ProjectId,
		taskId: opt(str()),
		sessionId: opt(str()),
		title: str(),
		branch: str(),
		prUrl: opt(str()),
		currentStage: str<StageKey>(),
		gateStatus: str<GateStatus>(),
		testsPassed: int(),
		testsTotal: int(),
		mustFixCount: int(),
		stages: json(arr(DevflowStage), { version: 1 }),
		decisions: json(arr(GateDecision), { version: 1 }),
		createdAtMs: int(),
		updatedAtMs: int(),
	},
	key: ["runId"],
});

export interface Tables {
	readonly projects: TableOf<typeof ProjectsTable>;
	readonly tasks: TableOf<typeof TasksTable>;
	readonly runs: TableOf<typeof DevflowRunsTable>;
}

export function openTables(self: StoreSelf<PiRoamPrincipal>): Tables {
	return {
		projects: self.table(ProjectsTable),
		tasks: self.table(TasksTable),
		runs: self.table(DevflowRunsTable),
	};
}

type RowIn<Definition> = Definition extends TableDefinition<infer Columns, infer _> ? RowOf<Columns> : never;
type PutIn<Definition> = Definition extends TableDefinition<infer Columns, infer _> ? PutRowOf<Columns> : never;
type ProjectRow = RowIn<typeof ProjectsTable>;
type TaskRow = RowIn<typeof TasksTable>;
type RunRow = RowIn<typeof DevflowRunsTable>;

export const projectOf = (row: ProjectRow): Project => ({ ...row });

export const taskOf = (row: TaskRow): Task => ({
	...row,
	sessionId: row.sessionId ?? null,
	startDate: row.startDate ?? null,
	dueDate: row.dueDate ?? null,
});

export const runOf = (row: RunRow): DevflowRun => ({
	...row,
	taskId: row.taskId ?? null,
	sessionId: row.sessionId ?? null,
	prUrl: row.prUrl ?? null,
	preset: "two_stage",
});

/** A row leaves a column out where the page has null. */
type WithoutNulls<Value> = { [Key in keyof Value]: Exclude<Value[Key], null> };
function withoutNulls<Value extends object>(value: Value): Partial<WithoutNulls<Value>> {
	return Object.fromEntries(Object.entries(value).filter(([, field]) => field !== null)) as Partial<
		WithoutNulls<Value>
	>;
}

export function taskRow(task: Task): PutIn<typeof TasksTable> {
	const { sessionId, startDate, dueDate, ...columns } = task;
	return { ...columns, ...withoutNulls({ sessionId, startDate, dueDate }) };
}

export function runRow(run: DevflowRun): PutIn<typeof DevflowRunsTable> {
	const { taskId, sessionId, prUrl, preset: _, ...columns } = run;
	return { ...columns, ...withoutNulls({ taskId, sessionId, prUrl }) };
}
