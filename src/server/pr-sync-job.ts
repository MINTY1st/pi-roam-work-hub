// Keeps on each run how its pull request is: asked of `gh` once when a run gets one, and whenever an owner asks. The
// question is a job, so no write of the hub waits for `gh`.

import {
	type Context,
	nul,
	obj,
	type PiRoamPrincipal,
	type StoreSelf,
	str,
	union,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import { DevflowRunId } from "../contract.ts";
import { PrSyncSnapshot, type SyncPrStatusAnswer, type SyncPrStatusDraft } from "../own.ts";
import { workHubPlugin } from "../plugin.ts";
import { isSyncable, syncPr } from "./gh-pr-sync.ts";
import { refuse } from "./project-writes.ts";
import { type RunRow, runOf, runRow, type Tables } from "./tables.ts";

const SyncPrJob = workHubPlugin.job("sync-pr", {
	version: 1,
	args: obj({ runId: DevflowRunId }),
	/** Null when the run or its pull request is gone. */
	result: union([obj({ prUrl: str(), prSync: PrSyncSnapshot }), nul()]),
	concurrency: 1,
	persist: { resume: "rerun" },
});

/** The owner's request for a run's pull request; runs that get one are asked about from here on. */
export function prSyncOf(self: StoreSelf<PiRoamPrincipal>, tables: Tables, runs: Watchable<RunRow[]>) {
	const job = self.job(SyncPrJob, {
		run: async ({ runId }, context) => {
			const row = await tables.runs.get({ runId }, context);
			const prUrl = row?.prUrl;
			if (prUrl === undefined || prUrl === null) return null;
			return { prUrl, prSync: await syncPr(prUrl, { signal: context.abortSignal }) };
		},
		finish: async (outcome, transaction) => {
			if (outcome.kind !== "done" || outcome.result === null) return;
			const { prUrl, prSync } = outcome.result;
			const row = await transaction.get(tables.runs, { runId: outcome.args.runId });
			// The answer is about the address it was asked for.
			if (row?.prUrl === prUrl) transaction.put(tables.runs, runRow({ ...runOf(row), prSync }));
		},
	});
	// One question at a time, in the order they came.
	let line: Promise<unknown> = Promise.resolve();
	const ask = (runId: DevflowRunId, context: Context) => {
		const asked = line.then(async () => (await job.start({ runId }, context, { key: runId })).outcome(context));
		line = asked.catch(() => undefined);
		return asked;
	};
	self.on(runs, async (_change, context) => {
		const isNew = (row: RunRow) => runOf(row).prSync === null && isSyncable(row.prUrl ?? null);
		for (const { runId } of runs.value.filter(isNew)) await ask(runId, context);
	});
	return async ({ runId }: SyncPrStatusDraft, context: Context): Promise<SyncPrStatusAnswer> => {
		const row = await tables.runs.get({ runId }, context);
		if (row === undefined) return refuse(`there is no pipeline run ${runId}`);
		if ((row.prUrl ?? null) === null) return refuse("this run has no pull request");
		const outcome = await ask(runId, context);
		return { prSync: outcome.kind === "done" ? (outcome.result?.prSync ?? null) : runOf(row).prSync };
	};
}
