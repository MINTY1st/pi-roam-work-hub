// What owners ask of managed runs: start one, decide its gate, stop it. Each is one transaction over the run, its entry
// in the ledger and the operation for its provider, and is sent once however often the click arrives (`operationId`).
// Nothing here calls a provider: `execution-dispatcher.ts` does, after the commit.

import { eq, forbidden, type PersonId, query, uuidv7 } from "@earendil-works/pi-roam/v1";
import type { DevflowRunId, DispatchId, OperationId, TaskId } from "../contract.ts";
import { decideGate, firstStageOf, firstStages, isActiveManagedRun, NOT_MANAGED } from "../domain/devflow-logic.ts";
import { targetColumnForManagedRun, withoutGate } from "../domain/execution-logic.ts";
import {
	DEFAULT_PIPELINE_PRESET,
	type DevflowRun,
	type GateDecisionDraft,
	LIMITS,
	type StartManagedRunAnswer,
	type StartManagedRunDraft,
	type StopManagedRunDraft,
} from "../own.ts";
import { all, assertRoom, projectNamed, refuse, type Write } from "./project-writes.ts";
import {
	DevflowRunsTable,
	ExecutionLedgerTable,
	ExecutionOperationsTable,
	type OperationRow,
	runOf,
	runRow,
	taskOf,
	withoutNulls,
} from "./tables.ts";
import { allTasks, placeTask, taskNamed } from "./task-writes.ts";

/** A request with the owner who made it: the server's own word, never the page's. */
export interface Personal<Draft> {
	readonly personId: PersonId;
	readonly draft: Draft;
}

export async function runNamed({ transaction, tables }: Write, runId: DevflowRunId): Promise<DevflowRun> {
	const row = await transaction.get(tables.runs, { runId });
	return row === undefined ? refuse(`there is no pipeline run ${runId}`) : runOf(row);
}

/** Moves the task of a managed run on to the column that fits how far the run is, last there. */
async function syncTaskColumn(write: Write, run: DevflowRun): Promise<void> {
	if (run.taskId === null) return;
	const row = await write.transaction.get(write.tables.tasks, { taskId: run.taskId as TaskId });
	if (row === undefined) return;
	const task = taskOf(row);
	const column = targetColumnForManagedRun(run, task.column);
	if (column !== undefined) placeTask(write, await allTasks(write), { ...task, column, updatedAtMs: write.atMs });
}

/** Writes a managed run, and with it its state into the ledger and its task's column. */
export async function putManaged(write: Write, run: DevflowRun): Promise<void> {
	const { transaction, tables, atMs } = write;
	await syncTaskColumn(write, run);
	transaction.put(tables.runs, runRow({ ...run, updatedAtMs: atMs }));
	if (run.dispatchId === null) return;
	const { executionState: status, externalRunId } = run;
	const known = externalRunId === null ? {} : { externalRunId };
	transaction.update(
		tables.ledger,
		{ dispatchId: run.dispatchId as DispatchId },
		{ status, ...known, updatedAtMs: atMs },
	);
}

/** Refuses an agent what would change a run a provider works on, or the task that it works from. */
export async function assertAgentMay(
	{ transaction, tables }: Write,
	{ runId, taskId }: { readonly runId?: DevflowRunId; readonly taskId?: TaskId },
): Promise<void> {
	const row = runId === undefined ? undefined : await transaction.get(tables.runs, { runId });
	if (row?.managed) throw forbidden("work-hub: only its provider reports on a managed run");
	if (taskId === undefined) return;
	const ofTask = query(DevflowRunsTable).where((run) => eq(run.taskId, taskId));
	if ((await all(transaction.rows(tables.runs, ofTask))).some(isActiveManagedRun))
		throw forbidden("work-hub: a managed run is at work on this task");
}

/** The answer to a start that was asked for before, or undefined for a new one. */
async function startedBefore(
	{ transaction, tables }: Write,
	{ operationId, taskId }: StartManagedRunDraft,
): Promise<StartManagedRunAnswer | undefined> {
	const before = await transaction.get(tables.operations, { operationId: operationId as OperationId });
	if (before === undefined) return undefined;
	const entry = await transaction.get(tables.ledger, { dispatchId: before.dispatchId });
	if (before.kind !== "start" || entry?.taskId !== taskId) return refuse("this operation's ID was used before");
	const { hubRunId: runId, dispatchId, attempt, status } = entry;
	return { runId, dispatchId, attempt, executionState: status, deduplicated: true };
}

/** The task to start, and which attempt at it this is. */
async function startable(write: Write, taskId: TaskId) {
	const { transaction, tables } = write;
	const task = await taskNamed(write, taskId);
	if (task.column !== "backlog") refuse("only a task in the backlog starts a pipeline");
	const runs = await all(transaction.rows(tables.runs, query(DevflowRunsTable)));
	if (runs.some((run) => run.taskId === taskId && isActiveManagedRun(run)))
		refuse("a managed run is at work on this task already");
	assertRoom(runs.length, LIMITS.devflows, "runs");
	const ofTask = query(ExecutionLedgerTable).where((entry) => eq(entry.taskId, taskId));
	return { task, attempt: (await all(transaction.rows(tables.ledger, ofTask))).length + 1 };
}

type NewRun = Pick<
	DevflowRun,
	"projectId" | "title" | "preset" | "attempt" | "executionState" | "approvedGoal" | "repoKey" | "baseBranch"
> & { readonly taskId: TaskId; readonly personId: PersonId; readonly briefId: string | null };

/** Stores a new managed run and its entry in the ledger, and moves its task. */
async function addManagedRun(write: Write, { personId, briefId, ...asked }: NewRun): Promise<DevflowRun> {
	const { transaction, tables, atMs } = write;
	const runId = uuidv7() as DevflowRunId;
	const dispatchId = uuidv7() as DispatchId;
	const { preset, projectId, taskId, attempt, executionState, repoKey, baseBranch } = asked;
	const run: DevflowRun = {
		...NOT_MANAGED,
		...asked,
		managed: true,
		runId,
		dispatchId,
		ownerPersonId: personId,
		sessionId: null,
		branch: "",
		prUrl: null,
		currentStage: firstStageOf(preset),
		gateStatus: "running",
		testsPassed: 0,
		testsTotal: 0,
		mustFixCount: 0,
		stages: firstStages(preset),
		decisions: [],
		createdAtMs: atMs,
		updatedAtMs: atMs,
	};
	transaction.put(tables.runs, runRow(run));
	transaction.put(tables.ledger, {
		dispatchId,
		projectId,
		taskId,
		hubRunId: runId,
		attempt,
		ownerPersonId: personId,
		status: executionState,
		...withoutNulls({ briefId, repoKey, baseBranch }),
		createdAtMs: atMs,
		updatedAtMs: atMs,
	});
	await syncTaskColumn(write, run);
	return run;
}

export async function startManagedRun(
	write: Write,
	{ personId, draft }: Personal<StartManagedRunDraft>,
	isWithoutProvider: boolean,
): Promise<StartManagedRunAnswer> {
	const known = await startedBefore(write, draft);
	if (known !== undefined) return known;
	const { taskId, preset = DEFAULT_PIPELINE_PRESET, repoKey = null, baseBranch = null, operationId } = draft;
	const approvedGoal = draft.goal.trim();
	if (approvedGoal === "") refuse("say what the pipeline is to reach");
	const { task, attempt } = await startable(write, taskId);
	const { projectId, title } = task;
	const { briefId } = await projectNamed(write, projectId);
	const executionState = isWithoutProvider ? "awaiting_provider" : "queued";
	const asked = {
		projectId,
		title,
		taskId,
		preset,
		attempt,
		executionState,
		approvedGoal,
		repoKey,
		baseBranch,
	} as const;
	const run = await addManagedRun(write, { ...asked, personId, briefId });
	ask(write, run, { operationId, kind: "start", ownerPersonId: personId });
	return { runId: run.runId, dispatchId: run.dispatchId as DispatchId, attempt, executionState, deduplicated: false };
}

type Asked = Pick<OperationRow, "kind" | "ownerPersonId"> &
	Partial<Pick<OperationRow, "stage" | "gateRevision" | "decisionId" | "note" | "state">> & {
		readonly operationId: string;
	};

/** Puts an operation on `run` into the outbox. */
function ask({ transaction, tables, atMs }: Write, run: DevflowRun, { operationId, ...asked }: Asked): void {
	transaction.put(tables.operations, {
		state: "pending",
		...asked,
		operationId: operationId as OperationId,
		dispatchId: run.dispatchId as DispatchId,
		hubRunId: run.runId,
		attempts: 0,
		createdAtMs: atMs,
		updatedAtMs: atMs,
	});
}

/** Whether `operationId` is one that this run had before; another run's is refused. */
async function isRepeated({ transaction, tables }: Write, runId: DevflowRunId, operationId: string): Promise<boolean> {
	const before = await transaction.get(tables.operations, { operationId: operationId as OperationId });
	if (before !== undefined && before.hubRunId !== runId) refuse("this operation's ID was used before");
	return before !== undefined;
}

export async function decideRunGate(write: Write, { personId, draft }: Personal<GateDecisionDraft>): Promise<null> {
	const { runId, ...decision } = draft;
	const run = await runNamed(write, runId);
	if (!run.managed) {
		const next = decideGate(run, decision, write.atMs);
		if (typeof next === "string") return refuse(next);
		write.transaction.put(write.tables.runs, runRow({ ...next, updatedAtMs: write.atMs }));
		return null;
	}
	const { operationId, action, stage } = decision;
	if (operationId === undefined) return refuse("a managed run's decision needs an operation's ID");
	if (await isRepeated(write, runId, operationId)) return null;
	const decisionId = uuidv7();
	const next = decideGate(run, decision, write.atMs, { personId, decisionId });
	if (typeof next === "string") return refuse(next);
	if (next === run) return null;
	await putManaged(write, next);
	ask(write, next, {
		operationId,
		kind: action === "approve" ? "approve_design" : "request_changes",
		stage,
		gateRevision: run.gateRevision,
		decisionId,
		note: decision.note.trim(),
		ownerPersonId: personId,
	});
	return null;
}

/** Takes what is still unsent of a run out of the outbox, but `kept`. */
export async function cancelLeft(write: Write, runId: DevflowRunId, kept?: OperationId): Promise<void> {
	const { transaction, tables, atMs } = write;
	const ofRun = query(ExecutionOperationsTable).where((row) => eq(row.hubRunId, runId));
	for (const { operationId, state } of await all(transaction.rows(tables.operations, ofRun)))
		if (operationId !== kept && (state === "pending" || state === "awaiting_provider"))
			transaction.update(tables.operations, { operationId }, { state: "cancelled", updatedAtMs: atMs });
}

/** Stops a run at once while no provider has it, else asks its provider to. */
export async function stopManagedRun(write: Write, { personId, draft }: Personal<StopManagedRunDraft>): Promise<null> {
	const { runId, operationId, reason = "" } = draft;
	const run = await runNamed(write, runId);
	if (!run.managed) return refuse("only a managed run can be stopped");
	if (await isRepeated(write, runId, operationId)) return null;
	if (run.executionState === "stopping" || run.executionState === "stopped") return null;
	if (!isActiveManagedRun(run)) return refuse("this run is over");
	await cancelLeft(write, runId);
	const isUnsent = run.executionState === "queued" || run.executionState === "awaiting_provider";
	const next = withoutGate(run, isUnsent ? "stopped" : "stopping");
	await putManaged(write, next);
	const state = isUnsent ? "succeeded" : "pending";
	ask(write, next, { operationId, kind: "stop", state, note: reason.trim(), ownerPersonId: personId });
	return null;
}
