// The gates that wait, in the owner's own inbox of Pi Roam: each is raised there once, for the owner alone.

import {
	type Ctx,
	eq,
	isChordError,
	type PiRoamPrincipal,
	query,
	type StoreSelf,
	sleep,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import { raiseAsServer, Things } from "@earendil-works/pi-roam/v1/server";
import type { ProjectId } from "../contract.ts";
import { closeReasonForRun, gateInputOf, gateKeyOf } from "../domain/inbox-logic.ts";
import { type ClosingInboxRequest, type DevflowRun, GateApprovalRequest, LIMITS } from "../own.ts";
import { workHubPlugin } from "../plugin.ts";
import { InboxRequestsTable, type RunRow, runOf, type Tables } from "./tables.ts";

/** How long the inbox is left alone while the things layer is not there. */
const AWAY_MS = 1_000;

const ASKER = { kind: "plugin", plugin: workHubPlugin.name, name: "Work Hub" } as const;

/** The bridge of the store object `self`: made by its factory, once. */
export class InboxBridge {
	readonly #self: StoreSelf<PiRoamPrincipal>;
	readonly #tables: Tables;
	readonly #runs: Watchable<readonly RunRow[]>;
	/** The requests that wait for an owner's page to close them. */
	readonly closing;

	constructor(self: StoreSelf<PiRoamPrincipal>, tables: Tables, runs: Watchable<readonly RunRow[]>) {
		this.#self = self;
		this.#tables = tables;
		this.#runs = runs;
		const closing = query(InboxRequestsTable).where(({ state }) => eq(state, "closing"));
		this.closing = self.derive(
			[self.query(tables.inboxRequests, closing, LIMITS.devflows)],
			([rows]): ClosingInboxRequest[] =>
				rows.map(({ requestId, closeReason }) => ({ requestId, reason: closeReason ?? "decided" })),
		);
		self.on(runs, (_change, context) => this.#raiseAll(context));
	}

	/** Raises every gate that waits and was not raised yet, once the things layer is there. */
	async #raiseAll(context: Ctx<PiRoamPrincipal>): Promise<void> {
		for (;;) {
			try {
				for (const run of this.#runs.value.map(runOf)) await this.#raise(run, context);
				return;
			} catch (error) {
				if (!isChordError(error, "unavailable")) throw error;
				await sleep(AWAY_MS, context);
			}
		}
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
				to: [await things.owner({}, context)],
				input,
				why: `The pipeline waits for approval at the ${input.stage} gate.`,
			},
			context,
		);
		const { runId, stage, gateRevision, managed } = input;
		await this.#self.tx(async (transaction) => {
			const now = await transaction.get(this.#tables.runs, { runId });
			const current = now === undefined ? undefined : runOf(now);
			const isOver = current === undefined || gateKeyOf(current) !== gateKey;
			const atMs = Date.now();
			transaction.put(this.#tables.inboxRequests, {
				gateKey,
				requestId,
				runId,
				stage,
				gateRevision,
				managed,
				...(isOver ? { state: "closing", closeReason: closeReasonForRun(current) } : { state: "open" }),
				createdAtMs: atMs,
				updatedAtMs: atMs,
			});
		}, context);
	}
}
