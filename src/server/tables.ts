// The hub's three tables. A stored column carries no pattern and no bounds (the methods' arguments and `domain.ts` check
// what is written), so a changed rule needs no migration; a changed column needs a new version (`evolveTable`).

import {
	arr,
	checkValue,
	evolveTable,
	int,
	type JsonValue,
	json,
	opt,
	type PiRoamPrincipal,
	type PutRowOf,
	type RowOf,
	type Schema,
	type StoreSelf,
	str,
	type TableDefinition,
	type TableOf,
} from "@earendil-works/pi-roam/v1";
import { DevflowRunId, ProjectId, TaskId } from "../contract.ts";
import {
	Adr,
	type DevflowRun,
	DevflowStage,
	DevflowStageV1,
	Diagram,
	GateDecision,
	GateDecisionV1,
	type GateStatus,
	type PipelinePreset,
	type Project,
	type ProjectStatus,
	Spec,
	type StageKey,
	type Task,
	type TaskColumn,
	type TaskPriority,
} from "../own.ts";
import { workHubPlugin } from "../plugin.ts";

/** The projects as the first releases stored them. Never edited: stores hold its rows. */
export const ProjectsTableV1 = workHubPlugin.table("projects", {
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

export const ProjectsTable = evolveTable(ProjectsTableV1, (table) => table.add("briefId", opt(str())));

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

/** The runs as the first release stored them, all of today's `two_stage` preset. Never edited: stores hold its rows. */
export const DevflowRunsTableV1 = workHubPlugin.table("devflow-runs", {
	version: 1,
	columns: {
		runId: DevflowRunId,
		projectId: ProjectId,
		taskId: opt(str()),
		sessionId: opt(str()),
		title: str(),
		branch: str(),
		prUrl: opt(str()),
		/** A plain text in the store; typed as today's, since a next version can't type a column anew. */
		currentStage: str<StageKey>(),
		gateStatus: str<GateStatus>(),
		testsPassed: int(),
		testsTotal: int(),
		mustFixCount: int(),
		stages: json(arr(DevflowStageV1), { version: 1 }),
		decisions: json(arr(GateDecisionV1), { version: 1 }),
		createdAtMs: int(),
		updatedAtMs: int(),
	},
	key: ["runId"],
});

const Stages = arr(DevflowStage);
const Decisions = arr(GateDecision);

const hasShape = <Value>(schema: Schema<Value>, value: unknown): value is Value =>
	checkValue(schema, value) === undefined;

/** A cell of version 1 as today's: every stage it names is one of today's too, so it is kept as it is. */
const keptAs =
	<Value>(schema: Schema<Value>) =>
	(old: JsonValue): Value => {
		if (!hasShape(schema, old)) throw new TypeError("work-hub: a stored run's cell has no known shape");
		return old;
	};

export const DevflowRunsTable = evolveTable(DevflowRunsTableV1, (table) =>
	table
		.add("preset", str<PipelinePreset>({ default: "two_stage" }))
		.json("stages", json(Stages, { version: 2, migrate: keptAs(Stages) }))
		.json("decisions", json(Decisions, { version: 2, migrate: keptAs(Decisions) })),
);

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
export type ProjectRow = RowIn<typeof ProjectsTable>;
type TaskRow = RowIn<typeof TasksTable>;
type RunRow = RowIn<typeof DevflowRunsTable>;

export const projectOf = (row: ProjectRow): Project => ({ ...row, briefId: row.briefId ?? null });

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
});

/** A row leaves a column out where the page has null. */
type WithoutNulls<Value> = { [Key in keyof Value]: Exclude<Value[Key], null> };
function withoutNulls<Value extends object>(value: Value): Partial<WithoutNulls<Value>> {
	return Object.fromEntries(Object.entries(value).filter(([, field]) => field !== null)) as Partial<
		WithoutNulls<Value>
	>;
}

export function projectRow(project: Project): PutIn<typeof ProjectsTable> {
	const { briefId, ...columns } = project;
	return { ...columns, ...withoutNulls({ briefId }) };
}

export function taskRow(task: Task): PutIn<typeof TasksTable> {
	const { sessionId, startDate, dueDate, ...columns } = task;
	return { ...columns, ...withoutNulls({ sessionId, startDate, dueDate }) };
}

export function runRow(run: DevflowRun): PutIn<typeof DevflowRunsTable> {
	const { taskId, sessionId, prUrl, ...columns } = run;
	return { ...columns, ...withoutNulls({ taskId, sessionId, prUrl }) };
}
