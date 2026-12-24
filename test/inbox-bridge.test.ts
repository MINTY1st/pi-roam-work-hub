// The gates of the hub in Pi Roam's own inbox, on a real server: raised for the owner alone and once, decided there,
// and closed when the hub decided them first.

import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, RequestInbox, sleep, until } from "@earendil-works/pi-roam/v1";
import {
	owner as machineOwner,
	type PagePerson,
	person,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { DevflowRunId } from "../src/contract.ts";
import { GateApprovalRequest, WorkHubRemote } from "../src/own.ts";
import { pluginCopy } from "./plugin-copy.ts";

const PATIENCE_MS = 8_000;

let plugin: string;
let server: TestServer;
let owner: PagePerson;

beforeEach(async () => {
	plugin = await pluginCopy();
	server = await testServer({ plugins: [plugin] }, context);
	owner = await machineOwner(server, context);
});

afterEach(async () => {
	await server?.close(context);
	await rm(plugin, { recursive: true, force: true });
});

async function openHub() {
	const hub = (await server.client(owner, context)).hold(WorkHubRemote, {}, context);
	await until(hub.snapshot, ({ version }) => version === 1, within("the hub", context));
	return hub;
}
type Hub = Awaited<ReturnType<typeof openHub>>;

/** A run of the owner's own that waits at its first gate. */
async function waitingRun(hub: Hub, title = "Search"): Promise<DevflowRunId> {
	const { projectId } = await hub.createProject({ title }, context);
	const { runId } = await hub.createDevflow({ projectId, title: `${title} index` }, context);
	await hub.updateDevflow({ runId, gateStatus: "awaiting_approval", stageSummary: "Two tables" }, context);
	return runId;
}

/** The open requests that `who` has. */
async function inboxOf(who: PagePerson, closed = false) {
	const inbox = (await server.client(who, context)).hold(RequestInbox, {}, context);
	return (await inbox.page({ closed, limit: 100 }, context)).rows;
}

/** The owner's open requests, once there are `count`: what they are when that does not come. */
async function raised(count: number) {
	const deadline = Date.now() + PATIENCE_MS;
	let rows = await inboxOf(owner);
	while (rows.length !== count && Date.now() < deadline) {
		await sleep(20, context);
		rows = await inboxOf(owner);
	}
	assert.equal(rows.length, count, "the owner's open requests");
	return rows;
}

it("T145 raises a gate that waits in the owner's inbox alone, and once across a restart", async () => {
	const ann = await person(server, { name: "Ann" }, context);
	const runId = await waitingRun(await openHub());
	const [request] = await raised(1);
	assert.equal(request?.type, GateApprovalRequest.name);
	const { runId: raisedFor, projectTitle, stageSummary, managed } = request?.input as Record<string, unknown>;
	assert.deepEqual([raisedFor, projectTitle, stageSummary, managed], [runId, "Search", "Two tables", false]);
	assert.equal(request?.asker, "Plugin"); // Pi Roam's word for a plugin that asks.
	assert.deepEqual(await inboxOf(ann), []);
	server = await server.restart(context);
	await waitingRun(await openHub(), "Login");
	const again = await raised(2);
	assert.equal(again.filter(({ request: id }) => id === request?.request).length, 1);
	assert.deepEqual(await inboxOf(ann), []);
	assert.deepEqual(server.errors, []);
});
