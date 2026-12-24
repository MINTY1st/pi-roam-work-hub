// The hub's tables: its projects, tasks and runs, and what managed runs asked of their provider. A stored column carries
// no pattern and no bounds (the methods' arguments and `domain.ts` check what is written), so a changed rule needs no
// migration; a changed column needs a new version (`evolveTable`).

import {
	arr,
	bool,
	checkValue,
	evolveTable,
	int,
	type JsonValue,
	json,
	opt,
	type PiRoamPrincipal,
	type PutRowOf,
	type RequestId,
	type RowOf,
	type Schema,
	type StoreSelf,
	str,
	type TableDefinition,
	type TableOf,
} from "@earendil-works/pi-roam/v1";
import { DevflowRunId, DispatchId, OperationId, ProjectId, TaskId } from "../contract.ts";
import {
	Adr,
	type DevflowRun,
	DevflowStage,
	DevflowStageV1,
	Diagram,
	type ExecutionState,
	GateDecision,
	GateDecisionV1,
	GateDecisionV2,
	type GateStatus,
	type InboxCloseReason,
	type PipelinePreset,
	type Project,
	type ProjectStatus,
	PrSyncSnapshot,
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
const DecisionsV2 = arr(GateDecisionV2);
const Decisions = arr(GateDecision);

const hasShape = <Value>(schema: Schema<Value>, value: unknown): value is Value =>
	checkValue(schema, value) === undefined;

/** A cell of an older version as today's: today's shape takes all that it holds, so it is kept as it is. */
const keptAs =
	<Value>(schema: Schema<Value>) =>
	(old: JsonValue): Value => {
		if (!hasShape(schema, old)) throw new TypeError("work-hub: a stored run's cell has no known shape");
		return old;
	};

/** The runs as version 0.2 stored them, before any provider worked on one. Never edited: stores hold its rows. */
export const DevflowRunsTableV2 = evolveTable(DevflowRunsTableV1, (table) =>
	table
		.add("preset", str<PipelinePreset>({ default: "two_stage" }))
		.json("stages", json(Stages, { version: 2, migrate: keptAs(Stages) }))
		.json("decisions", json(DecisionsV2, { version: 2, migrate: keptAs(DecisionsV2) })),
);

export const DevflowRunsTable = evolveTable(DevflowRunsTableV2, (table) =>
	table
		.add("managed", bool({ default: false }))
		.add("attempt", int({ default: 1 }))
		.add("gateRevision", int({ default: 1 }))
		.add("executionState", str<ExecutionState>({ default: "manual" }))
		.add("dispatchId", opt(str()))
		.add("externalRunId", opt(str()))
		.add("approvedGoal", opt(str()))
		.add("repoKey", opt(str()))
		.add("baseBranch", opt(str()))
		.add("ownerPersonId", opt(str()))
		.add("artifactDigest", opt(str()))
		.add("lastError", opt(str()))
		.add("prSync", opt(json(PrSyncSnapshot, { version: 1 })))
		.json("decisions", json(Decisions, { version: 3, migrate: keptAs(Decisions) })),
);

/** Every managed run there ever was, by its dispatch: it outlives the run, so no attempt is counted twice. */
export const ExecutionLedgerTable = workHubPlugin.table("execution-ledger", {
	version: 1,
	columns: {
		dispatchId: DispatchId,
		briefId: opt(str()),
		briefRevision: opt(str()),
		projectId: ProjectId,
		taskId: TaskId,
		hubRunId: DevflowRunId,
		attempt: int(),
		ownerPersonId: str(),
		providerId: opt(str()),
		externalRunId: opt(str()),
		repoKey: opt(str()),
		baseBranch: opt(str()),
		status: str<ExecutionState>(),
		createdAtMs: int(),
		updatedAtMs: int(),
	},
	key: ["dispatchId"],
});

export type OperationKind = "start" | "approve_design" | "request_changes" | "stop";
/** `in_flight` is from before the provider's call until its answer is stored: such a call is never made again blindly. */
export type OperationState = "pending" | "in_flight" | "awaiting_provider" | "succeeded" | "failed" | "cancelled";

/** What owners asked a provider for, each once: written with the run's change, called after it. */
export const ExecutionOperationsTable = workHubPlugin.table("execution-operations", {
	version: 1,
	columns: {
		operationId: OperationId,
		dispatchId: DispatchId,
		hubRunId: DevflowRunId,
		kind: str<OperationKind>(),
		stage: opt(str<StageKey>()),
		gateRevision: opt(int()),
		decisionId: opt(str()),
		note: opt(str()),
		ownerPersonId: str(),
		state: str<OperationState>(),
		attempts: int(),
		lastError: opt(str()),
		createdAtMs: int(),
		updatedAtMs: int(),
	},
	key: ["operationId"],
});

/** `closing` is from the gate's end until an owner's page has answered the request. */
export type InboxRequestState = "open" | "closing" | "settled";

/** What was raised in the owner's inbox of Pi Roam: one row for each gate that waited. */
export const InboxRequestsTable = workHubPlugin.table("inbox-requests", {
	version: 1,
	columns: {
		/** The gate's name (`gateKeyOf`). */
		gateKey: str(),
		requestId: str<RequestId>(),
		runId: DevflowRunId,
		stage: str<StageKey>(),
		gateRevision: int(),
		managed: bool(),
		state: str<InboxRequestState>(),
		/** Set once the hub ended the request, not its answer. */
		closeReason: opt(str<InboxCloseReason>()),
		createdAtMs: int(),
		updatedAtMs: int(),
	},
	key: ["gateKey"],
});

export interface Tables {
	readonly projects: TableOf<typeof ProjectsTable>;
	readonly tasks: TableOf<typeof TasksTable>;
	readonly runs: TableOf<typeof DevflowRunsTable>;
	readonly ledger: TableOf<typeof ExecutionLedgerTable>;
	readonly operations: TableOf<typeof ExecutionOperationsTable>;
	readonly inboxRequests: TableOf<typeof InboxRequestsTable>;
}

export function openTables(self: StoreSelf<PiRoamPrincipal>): Tables {
	return {
		projects: self.table(ProjectsTable),
		tasks: self.table(TasksTable),
		runs: self.table(DevflowRunsTable),
		ledger: self.table(ExecutionLedgerTable),
		operations: self.table(ExecutionOperationsTable),
		inboxRequests: self.table(InboxRequestsTable),
	};
}

type RowIn<Definition> = Definition extends TableDefinition<infer Columns, infer _> ? RowOf<Columns> : never;
type PutIn<Definition> = Definition extends TableDefinition<infer Columns, infer _> ? PutRowOf<Columns> : never;
export type ProjectRow = RowIn<typeof ProjectsTable>;
type TaskRow = RowIn<typeof TasksTable>;
export type RunRow = RowIn<typeof DevflowRunsTable>;
export type LedgerRow = RowIn<typeof ExecutionLedgerTable>;
export type OperationRow = RowIn<typeof ExecutionOperationsTable>;
export type InboxRequestRow = RowIn<typeof InboxRequestsTable>;

export const projectOf = (row: ProjectRow): Project => ({ ...row, briefId: row.briefId ?? null });

export const taskOf = (row: TaskRow): Task => ({
	...row,
	sessionId: row.sessionId ?? null,
	startDate: row.startDate ?? null,
	dueDate: row.dueDate ?? null,
});

/** The columns of a run that its row may leave out. */
const LEFT_OUT = [
	"taskId",
	"sessionId",
	"prUrl",
	"dispatchId",
	"externalRunId",
	"approvedGoal",
	"repoKey",
	"baseBranch",
	"ownerPersonId",
	"artifactDigest",
	"lastError",
	"prSync",
] as const satisfies readonly (keyof DevflowRun)[];
type LeftOut = Pick<DevflowRun, (typeof LEFT_OUT)[number]>;

export const runOf = (row: RunRow): DevflowRun => ({
	...row,
	...(Object.fromEntries(LEFT_OUT.map((name) => [name, row[name] ?? null])) as LeftOut),
});

/** A row leaves a column out where the page has null. */
type WithoutNulls<Value> = { [Key in keyof Value]: Exclude<Value[Key], null> };
export function withoutNulls<Value extends object>(value: Value): Partial<WithoutNulls<Value>> {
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
	const { taskId, sessionId, prUrl, dispatchId, externalRunId, approvedGoal, repoKey, baseBranch, ...rest } = run;
	const { ownerPersonId, artifactDigest, lastError, prSync, ...columns } = rest;
	return {
		...columns,
		...withoutNulls({ taskId, sessionId, prUrl, dispatchId, externalRunId, approvedGoal, repoKey, baseBranch }),
		...withoutNulls({ ownerPersonId, artifactDigest, lastError, prSync }),
	};
}
