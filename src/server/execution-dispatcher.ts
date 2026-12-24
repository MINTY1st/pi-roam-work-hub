// Managed runs and their provider: one round at a time, it sends what the outbox holds and asks how each run is.
// A provider is called outside of any transaction, by a job that marked its operation `in_flight` first. When the
// answer is lost (a crash, an error), no start and no approval is sent again: the next poll says what became of it.
// Stops and requests for changes are sent again, as no work comes of them.

import {
	awaitWithContext,
	type Context,
	type Ctx,
	eq,
	type FacetHost,
	keyedEntries,
	lit,
	nul,
	obj,
	opt,
	type PersonId,
	type PiRoamPrincipal,
	query,
	reportError,
	type Static,
	type StoreSelf,
	sleep,
	str,
	union,
	until,
	withAbortSignal,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { callerKey, OwnerAccess } from "@earendil-works/pi-roam/v1/server";
import {
	type ExecutionCommandResult,
	type ExecutionCorrelation,
	type WorkHubExecutionProvider,
	WorkHubExecutionProviders,
} from "../contract.server.ts";
import { DevflowRunId, type DispatchId, type OperationId, type RepoKey, type TaskId } from "../contract.ts";
import { isActiveManagedRun } from "../domain/devflow-logic.ts";
import {
	applyReport,
	ExecutionReport,
	holdsPlace,
	isBehind,
	nextOperation,
	withoutGate,
} from "../domain/execution-logic.ts";
import { type DevflowRun, LIMITS, OperationIdInput } from "../own.ts";
import { workHubPlugin } from "../plugin.ts";
import { cancelLeft, putManaged } from "./managed-writes.ts";
import { all, type Write } from "./project-writes.ts";
import {
	DevflowRunsTable,
	ExecutionOperationsTable,
	type LedgerRow,
	type OperationRow,
	runOf,
	type Tables,
} from "./tables.ts";

/** Whether `person` is an owner now, whatever they were when they asked. */
export async function isOwnerStill(person: PersonId, context: Ctx<PiRoamPrincipal>): Promise<boolean> {
	const access = await context.get(OwnerAccess, { callerKey: callerKey({ kind: "person", person, name: "" }) });
	return access.owner.value;
}

const EVERY_MS = 15_000;
/** How long one operation or question may take; what came of a longer one is asked for later. */
const CALL_MS = 60_000;
/** The refusal after which one that might be tried again is final. */
const TRIES = 3;

const DispatchAnswer = union([
	obj({ kind: lit("accepted"), externalRunId: str(), branch: opt(str()) }),
	obj({ kind: lit("already_handled"), externalRunId: str() }),
	obj({ kind: lit("rejected"), reason: str(), retryable: opt(lit(true)) }),
	obj({ kind: lit("owner_revoked") }),
	obj({ kind: lit("unconfigured") }),
	obj({ kind: lit("conflict") }),
]);
type DispatchAnswer = Static<typeof DispatchAnswer>;

/** One call of the provider for one operation: never made again by itself after a crash. */
const DispatchExecutionJob = workHubPlugin.job("dispatch-execution", {
	version: 1,
	args: obj({ operationId: OperationIdInput }),
	result: DispatchAnswer,
	concurrency: 1,
	persist: { resume: "abandon" },
});

/** One question to the provider how a run is; it answers `report: null` for a dispatch it never took. */
const PollExecutionJob = workHubPlugin.job("poll-execution", {
	version: 1,
	args: obj({ runId: DevflowRunId }),
	result: union([obj({ kind: lit("asked"), report: union([ExecutionReport, nul()]) }), obj({ kind: lit("unasked") })]),
	concurrency: 1,
	persist: { resume: "rerun" },
});

/** Serves the registry of providers: each by its id, the first by plugin name keeping one. */
export function serveProviders(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(WorkHubExecutionProviders, {
		compose: (table, { report }) => {
			const byId = keyedEntries(table, (provider) => ({ [provider.id]: provider }), report);
			return new Map([...byId].map(([id, { value }]) => [id, value] as const));
		},
	});
}

interface Job {
	readonly operation: OperationRow;
	readonly run: DevflowRun;
	readonly entry: LedgerRow;
}

const correlationOf = ({ operation, run, entry }: Job): ExecutionCorrelation => ({
	dispatchId: operation.dispatchId,
	hubRunId: operation.hubRunId,
	attempt: run.attempt,
	operationId: operation.operationId,
	projectId: run.projectId,
	taskId: run.taskId as TaskId,
	briefId: entry.briefId ?? null,
	briefRevision: entry.briefRevision ?? null,
	ownerPersonId: operation.ownerPersonId as PersonId,
	repoKey: run.repoKey as RepoKey | null,
	baseBranch: run.baseBranch,
});

/** Asks `provider` for what the operation says. */
function send(
	provider: WorkHubExecutionProvider,
	job: Job,
	taskDescription: string,
	context: Context,
): Promise<ExecutionCommandResult> {
	const { operation, run } = job;
	const correlation = correlationOf(job);
	const { externalRunId, preset, title: taskTitle, approvedGoal: goal } = run;
	const { kind, note = "", stage = run.currentStage, gateRevision = run.gateRevision, decisionId = "" } = operation;
	if (kind === "start")
		return provider.start(
			{ ...correlation, taskTitle, taskDescription, goal: goal ?? "", preset, stopAfterDesign: true },
			context,
		);
	if (kind === "stop") return provider.stop({ ...correlation, externalRunId, reason: note }, context);
	if (externalRunId === null) throw new Error("work-hub: the provider never named this run");
	const decided = { ...correlation, externalRunId, stage, gateRevision, decisionId, note };
	if (kind === "request_changes") return provider.requestChanges(decided, context);
	return provider.approveDesign({ ...decided, artifactDigest: run.artifactDigest }, context);
}

/** What a provider answered, as the job keeps it. */
function answerOf(result: ExecutionCommandResult): DispatchAnswer {
	if (result.kind === "already_handled") return { kind: "already_handled", externalRunId: result.externalRunId };
	if (result.kind === "rejected") {
		const reason = result.reason.slice(0, LIMITS.summary);
		return { kind: "rejected", reason, ...(result.retryable ? { retryable: true as const } : {}) };
	}
	const { branch } = result;
	return {
		kind: "accepted",
		externalRunId: result.externalRunId,
		...(branch === undefined ? {} : { branch: branch.slice(0, LIMITS.branch) }),
	};
}

/** The run once its provider took the operation. */
function taken(run: DevflowRun, kind: OperationRow["kind"], externalRunId: string, branch = run.branch): DevflowRun {
	const known = { ...run, externalRunId, branch, lastError: null };
	if (kind === "stop") return withoutGate(known, "stopped");
	if (kind === "request_changes" || run.executionState !== "dispatching") return known;
	return { ...known, executionState: "running", gateStatus: "running" };
}

/** The run once its operation came to nothing. One that was to stop runs on, for an owner to stop it again. */
function refused(run: DevflowRun, kind: OperationRow["kind"], lastError: string): DevflowRun {
	if (kind === "stop") return { ...run, executionState: "running", lastError };
	if (kind === "start" && run.executionState === "stopping") return { ...withoutGate(run, "stopped"), lastError };
	if (kind === "request_changes" || run.executionState !== "dispatching") return { ...run, lastError };
	return { ...withoutGate(run, "failed"), lastError };
}

/** The run whose operation waits to be sent: a start gives the place back. */
function waiting(run: DevflowRun, kind: OperationRow["kind"], state: "queued" | "awaiting_provider"): DevflowRun {
	return kind === "start" && run.executionState === "dispatching" ? { ...run, executionState: state } : run;
}

type Settled = Pick<OperationRow, "state"> & { readonly run: DevflowRun; readonly lastError?: string };

type Refusal = Extract<DispatchAnswer, { readonly kind: "rejected" | "owner_revoked" }>;

/** The run and the operation once it was refused: for good, or to be sent again. */
function settledRefusal(run: DevflowRun, { kind, attempts }: OperationRow, answer: Refusal): Settled {
	const lastError = answer.kind === "rejected" ? answer.reason : "the person who asked is no owner any more";
	const isDropped = kind !== "stop" && run.executionState === "stopping";
	const isFinal = answer.kind === "owner_revoked" || answer.retryable !== true || attempts >= TRIES || isDropped;
	if (isFinal) return { state: "failed", run: refused(run, kind, lastError), lastError };
	return { state: "pending", run: { ...waiting(run, kind, "queued"), lastError }, lastError };
}

/** What `answer` makes of the run and of the operation. */
function settled(run: DevflowRun, operation: OperationRow, answer: DispatchAnswer): Settled {
	const { kind } = operation;
	if (answer.kind === "accepted") {
		return { state: "succeeded", run: taken(run, kind, answer.externalRunId, answer.branch) };
	}
	if (answer.kind === "already_handled") return { state: "succeeded", run: taken(run, kind, answer.externalRunId) };
	if (answer.kind === "unconfigured")
		return { state: "awaiting_provider", run: waiting(run, kind, "awaiting_provider") };
	if (answer.kind === "conflict") return { state: "pending", run: waiting(run, kind, "queued") };
	return settledRefusal(run, operation, answer);
}

/** What a report makes of an operation whose answer was lost, and of its run. Null: the provider never had the run. */
function reconciled(run: DevflowRun, left: OperationRow | undefined, report: ExecutionReport | null): Settled {
	if (report === null) {
		if (run.executionState === "stopping") return { state: "succeeded", run: withoutGate(run, "stopped") };
		if (left?.kind !== "start") return { state: "failed", run };
		const lastError = "the start was interrupted before the provider had it";
		return { state: "failed", run: refused(run, "start", lastError), lastError };
	}
	const next = applyReport(run, report);
	const isUnheard =
		(left?.kind === "stop" && next.executionState === "stopping") ||
		(left?.kind === "request_changes" && isBehind(run, report));
	if (isUnheard) return { state: "pending", run: next };
	const isLost = left?.kind === "approve_design" && next.executionState === "awaiting_approval";
	return { state: isLost ? "failed" : "succeeded", run: next };
}

/** How often the runs are looked at, and how long a call may take; tests are in more of a hurry. */
export interface Pace {
	readonly everyMs?: number;
	readonly callMs?: number;
}

/** The dispatcher of the store object `self`: made by its factory, once. */
export class ExecutionDispatcher {
	readonly #self: StoreSelf<PiRoamPrincipal>;
	readonly #tables: Tables;
	readonly #callMs: number;
	readonly #dispatch;
	readonly #poll;
	/** Goes up when there may be something to send. */
	readonly #calls;
	/** The providers by id: what `providerStatusOf` is derived from. */
	readonly providers;
	/** The operation whose answer is awaited: no poll settles it. */
	#sending: string | undefined;

	constructor(self: StoreSelf<PiRoamPrincipal>, tables: Tables, { everyMs = EVERY_MS, callMs = CALL_MS }: Pace = {}) {
		this.#callMs = callMs;
		this.#self = self;
		this.#tables = tables;
		this.#calls = self.writable(0);
		this.providers = self.registry(WorkHubExecutionProviders);
		this.#dispatch = self.job(DispatchExecutionJob, {
			run: ({ operationId }, context) => this.#sent(operationId, context),
			finish: async (outcome, transaction) => {
				if (outcome.kind !== "done") return;
				await this.#settle({ transaction, tables, atMs: Date.now() }, outcome.args.operationId, outcome.result);
			},
		});
		this.#poll = self.job(PollExecutionJob, {
			run: ({ runId }, context) => this.#asked(runId, context),
			finish: async (outcome, transaction) => {
				if (outcome.kind !== "done" || outcome.result.kind !== "asked") return;
				await this.#reconcile({ transaction, tables, atMs: Date.now() }, outcome.args.runId, outcome.result.report);
			},
		});
		self.onLive((context) => this.#drive(everyMs, context));
	}

	/** Whether no provider is there; a start made now says so at once. */
	get isUnconfigured(): boolean {
		return this.providers.value.size === 0;
	}

	/** Looks at the outbox now. */
	wake(): void {
		this.#calls.set(this.#calls.value + 1);
	}

	/** The one provider there is; none while there are several. */
	#provider(): WorkHubExecutionProvider | undefined {
		const [first, second] = this.providers.value.values();
		return second === undefined ? first : undefined;
	}

	/** Rounds until the object ends: at each wake, at each change of the providers, and every `everyMs`. */
	async #drive(everyMs: number, context: Context): Promise<void> {
		let isTick = true;
		while (context.abortSignal?.aborted !== true) {
			const seen = this.#calls.value;
			const providers = this.providers.value;
			try {
				await this.#round(isTick, context);
			} catch (error) {
				if (context.abortSignal?.aborted) return;
				reportError("work-hub: a round of the managed runs failed", error, context);
			}
			const { context: waiting, cancel } = withCancel(context);
			const quiet = (promise: Promise<unknown>, isDue: boolean) =>
				promise.then(
					() => isDue,
					() => false,
				);
			isTick = await Promise.race([
				quiet(
					until(this.#calls, (calls) => calls !== seen, waiting),
					false,
				),
				quiet(
					until(this.providers, (now) => now !== providers, waiting),
					true,
				),
				quiet(sleep(everyMs, waiting), true),
			]);
			cancel();
		}
	}

	/** Sends all that can be sent; on a tick also what was refused for now, and then asks how the runs are. */
	async #round(isTick: boolean, context: Context): Promise<void> {
		await this.#label(context);
		let isRetrying = isTick;
		while (await this.#sendNext(isRetrying, context)) isRetrying = false;
		if (!isTick || this.#provider() === undefined) return;
		const unsent = new Set((await this.#unsent(context)).map(({ hubRunId }) => hubRunId));
		for (const { runId } of (await this.#runs(context)).filter(holdsPlace)) {
			if (unsent.has(runId)) continue;
			await (await this.#poll.start({ runId }, context, { key: runId })).outcome(context);
		}
		while (await this.#sendNext(false, context));
	}

	async #runs(context: Context): Promise<DevflowRun[]> {
		return (await all(this.#tables.runs.rows(query(DevflowRunsTable), context))).map(runOf);
	}

	async #unsent(context: Context): Promise<OperationRow[]> {
		return (await all(this.#tables.operations.rows(query(ExecutionOperationsTable), context))).filter(isUnsent);
	}

	#write<Answer>(context: Context, write: (write: Write) => Promise<Answer>): Promise<Answer> {
		return this.#self.tx((transaction) => write({ transaction, tables: this.#tables, atMs: Date.now() }), context);
	}

	/** Has each run that waits for its start say what for: a provider, or its turn. */
	async #label(context: Context): Promise<void> {
		const [from, to] = this.isUnconfigured
			? (["queued", "awaiting_provider"] as const)
			: (["awaiting_provider", "queued"] as const);
		const mislabeled = (await this.#runs(context)).filter((run) => run.managed && run.executionState === from);
		if (mislabeled.length === 0) return;
		await this.#write(context, async (write) => {
			for (const { runId } of mislabeled) {
				const row = await write.transaction.get(write.tables.runs, { runId });
				if (row?.executionState === from) await putManaged(write, { ...runOf(row), executionState: to });
			}
		});
	}

	/** Sends the next operation there is, if any, and stores what came of it. */
	async #sendNext(isRetrying: boolean, context: Context): Promise<boolean> {
		if (this.#provider() === undefined) return false;
		const unsent = (await this.#unsent(context)).filter(({ lastError }) => isRetrying || lastError === undefined);
		if (unsent.length === 0) return false;
		const next = nextOperation(unsent, await this.#runs(context));
		if (next === undefined) return false;
		const { operationId } = next;
		this.#sending = operationId;
		try {
			if (!(await this.#write(context, (write) => mark(write, next)))) return true;
			const sending = await this.#dispatch.start({ operationId }, context, { key: operationId });
			await sending.outcome(context);
		} finally {
			this.#sending = undefined;
		}
		return true;
	}

	/** The job's call, once the owner who asked is found to be one still. */
	async #sent(operationId: string, context: Ctx<PiRoamPrincipal>): Promise<DispatchAnswer> {
		const job = await this.#jobOf(operationId, context);
		const person = job.operation.ownerPersonId as PersonId;
		const limited = withAbortSignal(AbortSignal.timeout(this.#callMs), context);
		if (!(await awaitWithContext(isOwnerStill(person, context), limited))) return { kind: "owner_revoked" };
		const provider = this.#provider();
		if (provider === undefined) return { kind: this.isUnconfigured ? "unconfigured" : "conflict" };
		const { taskId } = job.entry;
		const task = await this.#tables.tasks.get({ taskId }, context);
		return answerOf(await awaitWithContext(send(provider, job, task?.description ?? "", limited), limited));
	}

	async #jobOf(operationId: string, context: Context): Promise<Job> {
		const { operations, runs, ledger } = this.#tables;
		const operation = await operations.get({ operationId: operationId as OperationId }, context);
		const row = operation && (await runs.get({ runId: operation.hubRunId }, context));
		const entry = operation && (await ledger.get({ dispatchId: operation.dispatchId }, context));
		if (operation === undefined || row === undefined || entry === undefined)
			throw new Error(`work-hub: the operation ${operationId} has no run any more`);
		return { operation, run: runOf(row), entry };
	}

	async #asked(
		runId: DevflowRunId,
		context: Context,
	): Promise<{ kind: "asked"; report: ExecutionReport | null } | { kind: "unasked" }> {
		const provider = this.#provider();
		const row = await this.#tables.runs.get({ runId }, context);
		if (provider === undefined || row === undefined || !holdsPlace(runOf(row))) return { kind: "unasked" };
		const { dispatchId, externalRunId, ownerPersonId, repoKey } = runOf(row);
		const request = {
			dispatchId: dispatchId as DispatchId,
			hubRunId: runId,
			externalRunId,
			ownerPersonId: ownerPersonId as PersonId,
			repoKey: repoKey as RepoKey | null,
		};
		const limited = withAbortSignal(AbortSignal.timeout(this.#callMs), context);
		const report = await awaitWithContext(provider.pollStatus(request, limited), limited);
		// JSON has no undefined, which a provider may well write for what it doesn't know.
		return { kind: "asked", report: report && (JSON.parse(JSON.stringify(report)) as ExecutionReport) };
	}

	/** Stores what the provider answered to an operation, unless a poll settled it before. */
	async #settle(write: Write, operationId: string, answer: DispatchAnswer): Promise<void> {
		const { transaction, tables } = write;
		const operation = await transaction.get(tables.operations, { operationId: operationId as OperationId });
		if (operation?.state !== "in_flight") return;
		const row = await transaction.get(tables.runs, { runId: operation.hubRunId });
		if (row !== undefined) await store(write, operation, settled(runOf(row), operation, answer));
	}

	async #reconcile(write: Write, runId: DevflowRunId, report: ExecutionReport | null): Promise<void> {
		const { transaction, tables } = write;
		const row = await transaction.get(tables.runs, { runId });
		if (row === undefined || !holdsPlace(runOf(row))) return;
		const ofRun = query(ExecutionOperationsTable).where((operation) => eq(operation.hubRunId, runId));
		const operations = await all(transaction.rows(tables.operations, ofRun));
		// What the owner asked for since goes first: the report is older.
		if (operations.some((operation) => isUnsent(operation) || operation.operationId === this.#sending)) return;
		const left = operations.find(({ state }) => state === "in_flight");
		await store(write, left, reconciled(runOf(row), left, report));
	}
}

const isUnsent = ({ state }: OperationRow): boolean => state === "pending" || state === "awaiting_provider";

/** Marks an operation as being sent, and its run; false when it was cancelled meanwhile. */
async function mark(write: Write, { operationId, kind, hubRunId: runId }: OperationRow): Promise<boolean> {
	const { transaction, tables, atMs } = write;
	const operation = await transaction.get(tables.operations, { operationId });
	const row = await transaction.get(tables.runs, { runId });
	if (operation === undefined || row === undefined || !isUnsent(operation)) return false;
	const attempts = operation.attempts + 1;
	transaction.update(tables.operations, { operationId }, { state: "in_flight", attempts, updatedAtMs: atMs });
	if (kind === "start") await putManaged(write, { ...runOf(row), executionState: "dispatching" });
	return true;
}

/** Stores a run and what became of its operation; one that is over leaves none to send. */
async function store(write: Write, operation: OperationRow | undefined, settled: Settled): Promise<void> {
	const { transaction, tables, atMs } = write;
	const { state, run, lastError } = settled;
	await putManaged(write, run);
	if (operation !== undefined) {
		const change = { state, updatedAtMs: atMs, ...(lastError === undefined ? {} : { lastError }) };
		transaction.update(tables.operations, { operationId: operation.operationId }, change);
	}
	if (!isActiveManagedRun(run)) await cancelLeft(write, run.runId, operation?.operationId);
}
