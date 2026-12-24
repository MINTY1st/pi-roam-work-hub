// The hub's store with a provider that the test plays, on a host of its own: owners by name, and a file that outlives it.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	type PersonId,
	until,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { OwnerAccess } from "@earendil-works/pi-roam/v1/server";
import { within } from "@earendil-works/pi-roam/v1/testing";
import {
	type ExecutionCommandResult,
	type ExecutionPollSnapshot,
	type WorkHubExecutionProvider,
	WorkHubExecutionProviders,
} from "../src/contract.server.ts";
import type { TaskId } from "../src/contract.ts";
import type { DevflowRun } from "../src/own.ts";
import type { Pace } from "../src/server/execution-dispatcher.ts";
import { on, type Store, storeFacet, storeOf } from "./old-store.ts";

export const OWNER = "01900000-0000-7000-8000-00000000000a" as PersonId;

/** A provider that notes what it is asked, and answers as the test says. */
export class Provider implements WorkHubExecutionProvider {
	readonly id: string;
	readonly displayName = "Robot";
	/** `[method, operationId or dispatchId]` of each command, in order. */
	readonly calls: { readonly method: string; readonly request: Readonly<Record<string, unknown>> }[] = [];
	/** What a poll of a dispatch says; null for one that is not there. */
	readonly reports = new Map<string, Omit<ExecutionPollSnapshot, "externalRunId">>();
	answer: (method: string) => ExecutionCommandResult | Promise<ExecutionCommandResult> | undefined = () => undefined;

	constructor(id = "robot") {
		this.id = id;
	}
	#called(method: string, request: object, phase?: "running" | "stopped"): Promise<ExecutionCommandResult> {
		this.calls.push({ method, request: request as Readonly<Record<string, unknown>> });
		const { dispatchId } = request as { dispatchId: string };
		const answer = this.answer(method);
		if (answer !== undefined) return Promise.resolve(answer);
		if (phase !== undefined) this.reports.set(dispatchId, { phase });
		return Promise.resolve({ kind: "accepted", externalRunId: `run-of-${dispatchId}` });
	}
	start = (request: object) => this.#called("start", request, "running");
	approveDesign = (request: object) => this.#called("approveDesign", request, "running");
	requestChanges = (request: object) => this.#called("requestChanges", request);
	stop = (request: object) => this.#called("stop", request, "stopped");
	pollStatus = async ({ dispatchId }: { readonly dispatchId: string }) => {
		const report = this.reports.get(dispatchId);
		return report === undefined ? null : { externalRunId: `run-of-${dispatchId}`, ...report };
	};
	/** The names of the commands so far. */
	get asked(): string[] {
		return this.calls.map(({ method }) => method);
	}
}

export interface Hub {
	readonly store: Store;
	/** Sets whether the owner is one still. */
	readonly setOwner: (isOwner: boolean) => void;
	/** A backlog task in a project of its own. */
	readonly task: (title: string) => Promise<TaskId>;
	/** Starts a run for a task; the operation is named after the task's title. */
	readonly start: (taskId: TaskId, operationId: string) => Promise<DevflowRun>;
	readonly run: (runId: string) => DevflowRun;
	/** Waits until the run is as `done` says. */
	readonly shows: (runId: string, done: (run: DevflowRun) => boolean) => Promise<DevflowRun>;
}

/** Says of every caller what `isOwner` says when it is asked. */
const ownersFacet = (isOwner: () => boolean) =>
	defineFacet((host) => {
		host.serve(OwnerAccess, (_params, self) => {
			const owner = self.writable<boolean>(isOwner());
			return { owner: self.derive([owner], ([value]) => value) };
		});
	});

const providerFacet = (provider: WorkHubExecutionProvider) =>
	defineFacet((host) => {
		contribute(host, `test.provider-${provider.id}`, (self) => self.contribute(WorkHubExecutionProviders, provider));
	});

const PACE = { everyMs: 20 };

/** Opens the store file at `path` with `providers` connected, for `work`. */
export function withHub(
	path: string,
	providers: readonly WorkHubExecutionProvider[],
	work: (hub: Hub) => Promise<void>,
	pace: Pace = PACE,
): Promise<void> {
	let isOwner = true;
	const facets = {
		"work-hub": storeFacet(pace),
		owners: ownersFacet(() => isOwner),
		...Object.fromEntries(providers.map((provider) => [`plugin-${provider.id}`, providerFacet(provider)])),
	};
	return on(path, facets, async (host) => {
		const store = await storeOf(host);
		const find = (runId: string) => store.snapshot.value.devflows.find((run) => run.runId === runId);
		const run = (runId: string) => find(runId) ?? assert.fail(`no run ${runId}`);
		await work({
			store,
			setOwner: (still) => {
				isOwner = still;
			},
			task: async (title) => {
				const { projectId } = await store.createProject({ title }, context);
				return (await store.createTask({ projectId, title, description: "As said" }, context)).taskId;
			},
			start: async (taskId, operationId) => {
				const draft = { taskId, goal: "Up to the PR", operationId } as const;
				const { runId } = await store.startManagedRun({ personId: OWNER, draft: draft as never }, context);
				return run(runId);
			},
			run,
			shows: async (runId, done) => {
				const soon = withAbortSignal(AbortSignal.timeout(5_000), within(`the run ${runId}`, context));
				await until(store.snapshot, () => done(run(runId)), soon);
				return run(runId);
			},
		});
	});
}

/** Runs `work` with the path of a new store file. */
export async function withFile(work: (path: string) => Promise<void>): Promise<void> {
	const folder = await mkdtemp(join(tmpdir(), "work-hub-managed-"));
	try {
		await work(join(folder, "store.db"));
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
}
