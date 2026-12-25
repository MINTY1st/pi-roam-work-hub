import assert from "node:assert/strict";
import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, SIGN_IN_STORAGE, until } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { Browser, DESKTOP, type OpenedPage, openPage, owner, person, within } from "@earendil-works/pi-roam/v1/testing";
import type { OperationId } from "../src/contract.ts";
import { assertQuiet, ENTRY, hubOf, openSession, sessionOn } from "./browser-kit.ts";
import { pluginCopy, providerPlugin, quicken } from "./plugin-copy.ts";

export const BRANCH = "feature/new-search-index";
export const PULL = "https://github.com/octo/index/pull/12";
export const TASK = "Index search results";

async function managedGate(started: OpenedPage, provider: string) {
	const hub = await hubOf(started);
	const { projectId } = await hub.createProject({ title: "Search" }, context);
	const { taskId } = await hub.createTask({ projectId, title: TASK }, context);
	const { runId } = await hub.startManagedRun(
		{ taskId, goal: "Index the catalog", operationId: "operation-1" as OperationId },
		context,
	);
	await until(
		hub.snapshot,
		({ devflows }) => devflows[0]?.executionState === "awaiting_approval",
		within("the provider's gate", context),
	);
	const publish = async () => {
		// Atomic rename: the provider polls the file throughout this test.
		const pending = join(provider, "next-report");
		await writeFile(pending, JSON.stringify({ branch: BRANCH, prUrl: PULL }));
		await rename(pending, join(provider, "report"));
		await until(hub.snapshot, ({ devflows }) => devflows[0]?.prUrl === PULL, within("the provider's PR", context));
		await hub.syncPrStatus({ runId }, context);
		await until(
			hub.snapshot,
			({ devflows }) => devflows[0]?.prSync?.status === "synced",
			within("PR and checks", context),
		);
	};
	const assertApproved = async () => {
		await until(
			hub.snapshot,
			({ devflows }) => devflows[0]?.executionState === "completed",
			within("the approved run", context),
		);
		assert.deepEqual(
			hub.snapshot.value.devflows[0]?.decisions.map(({ action }) => action),
			["approve"],
		);
		assert.deepEqual((await readFile(join(provider, "calls"), "utf8")).trim().split("\n"), [
			"start",
			"approveDesign",
		]);
	};
	return { started, runId, publish, assertApproved };
}

/** A local managed provider and local gh answer, both disposable and isolated from the user's accounts. */
export async function withGate(check: (gate: Awaited<ReturnType<typeof managedGate>>) => Promise<void>) {
	const folders: string[] = [];
	const previous = process.env.PATH;
	try {
		const bin = await mkdtemp(join(tmpdir(), "work-hub-chrome-"));
		folders.push(bin);
		const status = {
			state: "OPEN",
			isDraft: false,
			mergeable: "MERGEABLE",
			statusCheckRollup: [{ conclusion: "SUCCESS" }],
		};
		await writeFile(join(bin, "gh"), `#!/bin/sh\necho '${JSON.stringify(status)}'\n`, { mode: 0o755 });
		process.env.PATH = `${bin}:${previous}`;
		const hub = await pluginCopy();
		folders.push(hub);
		await quicken(hub);
		const provider = await providerPlugin(hub, { branch: BRANCH });
		folders.push(provider);
		const started = await openPage({ plugins: [hub, provider], as: owner, viewport: DESKTOP }, context);
		try {
			await openSession(started, await sessionOn(started, "Research"));
			await started.browser.wait(`document.querySelector('${ENTRY}')`);
			await check(await managedGate(started, provider));
			await assertQuiet(started);
		} finally {
			await started.close(context);
		}
	} finally {
		process.env.PATH = previous;
		for (const folder of folders) await rm(folder, { recursive: true, force: true });
	}
}

/** A different browser and temporary test principal on the same local server. */
export async function withReader({ server, origin }: OpenedPage, check: (browser: Browser) => Promise<void>) {
	const root = await server.host.root(async (scope) => (await scope.get(Things, {})).pi({}, scope), context);
	const reader = await person(server, { name: "Reader", in: [root] }, context);
	const issued = await server.host.root(
		async (scope) =>
			(await scope.get(SignIns, {})).issue(
				{
					person: reader.person,
					name: reader.name,
					provider: "test",
					subject: reader.person,
					label: "browser test",
					kind: "browser",
				},
				scope,
			),
		context,
	);
	const browser = await Browser.start();
	try {
		await browser.size(DESKTOP);
		await browser.open(`${origin}/_pi-roam/signed-in`);
		await browser.evaluate(
			`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(issued.token)})`,
		);
		await check(browser);
		assert.deepEqual(await browser.leave(), []);
		assert.deepEqual(browser.errors, []);
	} finally {
		await browser.close();
	}
}
