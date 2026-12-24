// A store file as the first release left it, and as this one opens it: the hub's store alone on a host of its own.

import assert from "node:assert/strict";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	method,
	obj,
	openStore,
	type PiRoamPrincipal,
	type PutRowOf,
	Server,
	sqliteBackend,
	type TableDefinition,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { workHubPlugin } from "../src/plugin.ts";
import { type Pace, serveProviders } from "../src/server/execution-dispatcher.ts";
import { serveStore, WorkHubStore } from "../src/server/store.ts";
import { DevflowRunsTableV1, DevflowRunsTableV2, ProjectsTableV1 } from "../src/server/tables.ts";

type ColumnsOf<Definition> = Definition extends TableDefinition<infer Columns, infer _> ? Columns : never;
type OldRun = PutRowOf<ColumnsOf<typeof DevflowRunsTableV1>>;
type RunV2 = PutRowOf<ColumnsOf<typeof DevflowRunsTableV2>>;
type OldProject = PutRowOf<ColumnsOf<typeof ProjectsTableV1>>;

/** The store's own name, so its tables are the ones that `serveStore` opens. */
const OldStore = workHubPlugin.local("store", {
	version: 1,
	params: {},
	members: { put: method(obj({})) },
});

const oldRunFacet = (run: OldRun) =>
	defineFacet((host) => {
		host.serve(OldStore, (_params, self) => {
			const runs = self.table(DevflowRunsTableV1);
			return {
				put: (_request, callContext) =>
					self.tx(async (transaction) => {
						transaction.put(runs, run);
						return null;
					}, callContext),
			};
		});
	});

const runV2Facet = (run: RunV2) =>
	defineFacet((host) => {
		host.serve(OldStore, (_params, self) => {
			const runs = self.table(DevflowRunsTableV2);
			return {
				put: (_request, callContext) =>
					self.tx(async (transaction) => {
						transaction.put(runs, run);
						return null;
					}, callContext),
			};
		});
	});

const oldProjectFacet = (project: OldProject) =>
	defineFacet((host) => {
		host.serve(OldStore, (_params, self) => {
			const projects = self.table(ProjectsTableV1);
			return {
				put: (_request, callContext) =>
					self.tx(async (transaction) => {
						transaction.put(projects, project);
						return null;
					}, callContext),
			};
		});
	});

/** Runs `work` with the store file at `path` and the plugins `facets` on it. */
export async function on(
	path: string,
	facets: Readonly<Record<string, Facet<PiRoamPrincipal>>>,
	work: (host: Host<PiRoamPrincipal>) => Promise<void>,
): Promise<void> {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load(
			Object.entries(facets).map(([name, facet]) => ({ name, facet })),
			context,
		);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}

const writeOld = (path: string, facet: Facet<PiRoamPrincipal>): Promise<void> =>
	on(path, { "work-hub": facet }, async (host) => {
		await (await host.get(OldStore, {}, context)).put({}, context);
	});

/** Writes `run` into a store file at `path` with the first release's table. */
export const writeOldRun = (path: string, run: OldRun): Promise<void> => writeOld(path, oldRunFacet(run));

/** Writes `run` into a store file at `path` with version 0.2's table. */
export const writeRunV2 = (path: string, run: RunV2): Promise<void> => writeOld(path, runV2Facet(run));

/** Writes `project` into a store file at `path` with the first release's table. */
export const writeOldProject = (path: string, project: OldProject): Promise<void> =>
	writeOld(path, oldProjectFacet(project));

export type Store = Awaited<ReturnType<typeof storeOf>>;
export const storeOf = (host: Host<PiRoamPrincipal>) => host.get(WorkHubStore, {}, context);

/** The hub's registry and its store, which looks after its managed runs at `pace`. */
export const storeFacet = (pace: Pace = {}) =>
	defineFacet((host) => {
		serveProviders(host);
		serveStore(host, pace);
	});

/** Opens the store file at `path` with today's store, for `work`. */
export const withStore = (path: string, work: (store: Store) => Promise<void>): Promise<void> =>
	on(path, { "work-hub": storeFacet() }, async (host) => work(await storeOf(host)));
