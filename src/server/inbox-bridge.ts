// The gates that wait, in the owner's own inbox of Pi Roam: each is raised there once, for the owner alone, and what the
// owner says there is decided here as if they had said it in the hub.

import {
	type Ctx,
	checkValue,
	eq,
	isChordError,
	ne,
	type PersonId,
	type PiRoamPrincipal,
	query,
	type RequestId,
	reportError,
	type StoreSelf,
	sleep,
	until,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import { RequestOutcomeOf, raiseAsServer, Things } from "@earendil-works/pi-roam/v1/server";
import type { ProjectId } from "../contract.ts";
import { closeReasonForRun, gateInputOf, gateKeyOf, inboxDecisionOperationId } from "../domain/inbox-logic.ts";
import {
	type ClosingInboxRequest,
	type DevflowRun,
	GateApprovalAnswer,
	GateApprovalRequest,
	type GateDecisionDraft,
	LIMITS,
} from "../own.ts";
import { workHubPlugin } from "../plugin.ts";
import { isOwnerStill } from "./execution-dispatcher.ts";
import { decideRunGate } from "./managed-writes.ts";
import { all, type Write } from "./project-writes.ts";
import { type InboxRequestRow, InboxRequestsTable, type RunRow, runOf, type Tables } from "./tables.ts";

/** How long the inbox is left alone while the things layer is not there. */
const AWAY_MS = 1_000;

/** Beyond one for each run there are those that no page has closed yet. */
const UNSETTLED_AT_MOST = 2 * LIMITS.devflows;

const ASKER = { kind: "plugin", plugin: workHubPlugin.name, name: "Work Hub" } as const;

/** What stands for the reason of a request that was declined without one. */
const DECLINED = "Declined in Pi Roam's inbox";

type RowOutcome = Awaited<ReturnType<typeof outcomeOf>>;

/** How the request ended, once it did. */
async function outcomeOf(request: RequestId, context: Ctx<PiRoamPrincipal>) {
	const { outcome } = await context.get(RequestOutcomeOf, { request });
	await until(outcome, ({ kind }) => kind !== "open", context);
	return outcome.value;
}

interface Decided {
	readonly personId: PersonId;
	readonly decision: Pick<GateDecisionDraft, "action" | "note" | "overrideMustFix" | "operationId">;
}

/** What the owner decided by it, or undefined for a request that ended without a decision. */
function decidedBy(requestId: RequestId, outcome: RowOutcome): Decided | undefined {
	if (outcome.kind === "declined") {
		const operationId = inboxDecisionOperationId("decline", requestId);
		const note = outcome.why?.trim() || DECLINED;
		return { personId: outcome.by, decision: { action: "request_changes", note, operationId } };
	}
	if (outcome.kind !== "resolved") return undefined;
	const [given] = outcome.answers;
	if (given === undefined || !isAnswer(given.answer) || given.answer.kind !== "decision") return undefined;
	const { action, note, overrideMustFix } = given.answer;
	const operationId = inboxDecisionOperationId("answer", requestId);
	return { personId: given.person, decision: { action, note, overrideMustFix, operationId } };
}

const isAnswer = (value: unknown): value is GateApprovalAnswer => checkValue(GateApprovalAnswer, value) === undefined;

/** What the request's row says once its gate is over, or undefined while the run `row` still waits at it. */
function endOf(gateKey: string, row: RunRow | undefined) {
	const run = row === undefined ? undefined : runOf(row);
	if (run !== undefined && gateKeyOf(run) === gateKey) return undefined;
	return { state: "closing", closeReason: closeReasonForRun(run) } as const;
}

/** Who started the run, as long as they are an owner. */
async function starterOf({ ownerPersonId }: DevflowRun, context: Ctx<PiRoamPrincipal>): Promise<PersonId | undefined> {
	const starter = ownerPersonId as PersonId | null;
	return starter !== null && (await isOwnerStill(starter, context)) ? starter : undefined;
}

/** The bridge of the store object `self`: made by its factory, once. */
export class InboxBridge {
	readonly #self: StoreSelf<PiRoamPrincipal>;
	readonly #tables: Tables;
	readonly #runs: Watchable<readonly RunRow[]>;
	readonly #onDecided: () => void;
	/** The requests whose end is not dealt with. */
	readonly #unsettled: Watchable<readonly InboxRequestRow[]>;
	/** Those of them that are followed. */
	readonly #followed = new Set<RequestId>();
	/** The requests that wait for an owner's page to close them. */
	readonly closing;

	/** `onDecided` is told when a decision may have left something for the provider. */
	constructor(
		self: StoreSelf<PiRoamPrincipal>,
		tables: Tables,
		runs: Watchable<readonly RunRow[]>,
		onDecided: () => void,
	) {
		this.#onDecided = onDecided;
		this.#self = self;
		this.#tables = tables;
		this.#runs = runs;
		const unsettled = query(InboxRequestsTable).where(({ state }) => ne(state, "settled"));
		this.#unsettled = self.query(tables.inboxRequests, unsettled, UNSETTLED_AT_MOST);
		this.closing = self.derive([this.#unsettled], ([rows]): ClosingInboxRequest[] =>
			rows
				.filter(({ state }) => state === "closing")
				.map(({ requestId, closeReason }) => ({ requestId, reason: closeReason ?? "decided" })),
		);
		self.on(runs, (_change, context) => this.#keepUp(context));
		self.onLive((context) => this.#followAll(context));
	}

	/** Closes the requests of the gates that are over, and raises every gate that waits and was not raised yet. */
	async #keepUp(context: Ctx<PiRoamPrincipal>): Promise<void> {
		for (;;) {
			try {
				await this.#closeOver(context);
				for (const run of this.#runs.value.map(runOf)) await this.#raise(run, context);
				return;
			} catch (error) {
				if (!isChordError(error, "unavailable")) throw error;
				await sleep(AWAY_MS, context);
			}
		}
	}

	/** Leaves the open requests whose gate is over for an owner's page to close: the server can't withdraw them. */
	async #closeOver(context: Ctx<PiRoamPrincipal>): Promise<void> {
		await this.#self.tx(async (transaction) => {
			const open = query(InboxRequestsTable).where(({ state }) => eq(state, "open"));
			for (const { gateKey, runId } of await all(transaction.rows(this.#tables.inboxRequests, open))) {
				const ended = endOf(gateKey, await transaction.get(this.#tables.runs, { runId }));
				if (ended === undefined) continue;
				transaction.update(this.#tables.inboxRequests, { gateKey }, { ...ended, updatedAtMs: Date.now() });
			}
		}, context);
	}

	/** Raising again under the same key answers the same request, so a crash before the row is kept makes no second. */
	async #raise(run: DevflowRun, context: Ctx<PiRoamPrincipal>): Promise<void> {
		const gateKey = gateKeyOf(run);
		if (gateKey === undefined) return;
		if ((await this.#tables.inboxRequests.get({ gateKey }, context)) !== undefined) return;
		const things = await context.get(Things, {});
		const project = await this.#tables.projects.get({ projectId: run.projectId as ProjectId }, context);
		const input = gateInputOf(run, project);
		const { request: requestId } = await raiseAsServer(
			things,
			GateApprovalRequest,
			{
				workspace: await things.pi({}, context),
				by: ASKER,
				key: gateKey,
				to: [(await starterOf(run, context)) ?? (await things.owner({}, context))],
				input,
				why: `The pipeline waits for approval at the ${input.stage} gate.`,
			},
			context,
		);
		const { runId, stage, gateRevision, managed } = input;
		await this.#self.tx(async (transaction) => {
			const ended = endOf(gateKey, await transaction.get(this.#tables.runs, { runId }));
			const atMs = Date.now();
			transaction.put(this.#tables.inboxRequests, {
				gateKey,
				requestId,
				runId,
				stage,
				gateRevision,
				managed,
				...(ended ?? { state: "open" }),
				createdAtMs: atMs,
				updatedAtMs: atMs,
			});
		}, context);
	}

	/** Follows every request until its end is dealt with, those of an earlier start too. */
	async #followAll(context: Ctx<PiRoamPrincipal>): Promise<void> {
		const isNew = ({ requestId }: InboxRequestRow) => !this.#followed.has(requestId);
		for (;;) {
			await until(this.#unsettled, (rows) => rows.some(isNew), context);
			for (const row of this.#unsettled.value.filter(isNew)) {
				this.#followed.add(row.requestId);
				void this.#follow(row, context);
			}
		}
	}

	async #follow(row: InboxRequestRow, context: Ctx<PiRoamPrincipal>): Promise<void> {
		while (context.abortSignal?.aborted !== true) {
			try {
				await this.#settle(row, await outcomeOf(row.requestId, context), context);
				return;
			} catch (error) {
				if (context.abortSignal?.aborted) return;
				if (!isChordError(error, "unavailable"))
					reportError("work-hub: a request in the inbox was not followed", error, context);
				await sleep(AWAY_MS, context).catch(() => undefined);
			}
		}
	}

	/** Decides the gate as the request's outcome says, if it still waits, and is done with the request. */
	async #settle({ gateKey, requestId }: InboxRequestRow, outcome: RowOutcome, context: Ctx<PiRoamPrincipal>) {
		const decided = decidedBy(requestId, outcome);
		const isOwners = decided !== undefined && (await isOwnerStill(decided.personId, context));
		await this.#self.tx(async (transaction) => {
			const write = { transaction, tables: this.#tables, atMs: Date.now() };
			const row = await transaction.get(this.#tables.inboxRequests, { gateKey });
			if (row === undefined || row.state === "settled") return;
			if (isOwners) await decideOnce(write, row, decided);
			transaction.update(this.#tables.inboxRequests, { gateKey }, { state: "settled", updatedAtMs: write.atMs });
		}, context);
		this.#onDecided();
	}
}

/** Decides the gate that `row` was raised for, unless it is over or the hub refuses the decision. */
async function decideOnce(write: Write, row: InboxRequestRow, { personId, decision }: Decided): Promise<void> {
	const { gateKey, runId, stage, gateRevision, managed } = row;
	const run = await write.transaction.get(write.tables.runs, { runId });
	if (run === undefined || gateKeyOf(runOf(run)) !== gateKey) return;
	const draft = { ...decision, runId, stage, ...(managed ? { gateRevision } : {}) };
	try {
		await decideRunGate(write, { personId, draft });
	} catch (error) {
		if (!isChordError(error, "invalid")) throw error;
	}
}
