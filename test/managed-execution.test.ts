// Managed runs from an owner's click to the provider and back: once each, one at a time, and only as an owner says.

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, sleep } from "@earendil-works/pi-roam/v1";
import type { DevflowRunId } from "../src/contract.ts";
import type { DevflowRun, GateDecisionDraft } from "../src/own.ts";
import { type Hub, OWNER, Provider, withFile, withHub } from "./execution-kit.ts";

const invalid = { code: "invalid" };
const decision = (run: DevflowRun, action: "approve" | "request_changes", operationId: string) => ({
	personId: OWNER,
	draft: {
		runId: run.runId,
		stage: run.currentStage,
		action,
		note: action === "approve" ? "" : "Smaller",
		gateRevision: run.gateRevision,
		operationId,
	} as GateDecisionDraft,
});
const stopping = (runId: DevflowRunId, operationId: string) =>
	({ personId: OWNER, draft: { runId, operationId } }) as Parameters<Hub["store"]["stopManagedRun"]>[0];
const quiet = () => sleep(120, context);

/** The run at its gate, which the provider opens. */
async function atGate(hub: Hub, provider: Provider, run: DevflowRun, more = {}): Promise<DevflowRun> {
	await hub.shows(run.runId, ({ executionState }) => executionState === "running");
	provider.reports.set(run.dispatchId ?? "", { phase: "awaiting_approval", artifactDigest: "v1", ...more });
	return hub.shows(run.runId, ({ executionState }) => executionState === "awaiting_approval");
}

it("T122 starts a managed run once for an operation, and none by moving a card", () =>
	withFile((path) =>
		withHub(path, [], async ({ store, task, start, run }) => {
			const taskId = await task("Search");
			for (const column of ["in_progress", "review", "done", "backlog"] as const)
				await store.updateTask({ taskId, column }, context);
			assert.deepEqual(store.snapshot.value.devflows, []);
			const first = await start(taskId, "operation-1");
			assert.deepEqual(
				[first.managed, first.taskId, first.approvedGoal, first.ownerPersonId, first.attempt, first.preset],
				[true, taskId, "Up to the PR", OWNER, 1, "standard"],
			);
			const draft = { taskId, goal: "Up to the PR", operationId: "operation-1" } as never;
			const again = await store.startManagedRun({ personId: OWNER, draft }, context);
			assert.deepEqual([again.runId, again.deduplicated], [first.runId, true]);
			await assert.rejects(start(taskId, "operation-2"), invalid, "one at a time for a task");
			const other = await task("Login");
			await assert.rejects(start(other, "operation-1"), invalid, "another task's operation");
			await store.updateTask({ taskId: other, column: "review" }, context);
			await assert.rejects(start(other, "operation-3"), invalid, "out of the backlog");
			await store.stopManagedRun(stopping(first.runId, "operation-4"), context);
			assert.equal(run(first.runId).executionState, "stopped");
			assert.equal((await start(taskId, "operation-5")).attempt, 2);
		}),
	));

it("T122 keeps what a run at work needs: itself, its task and its project", () =>
	withFile((path) =>
		withHub(path, [], async ({ store, task, start }) => {
			const taskId = await task("Search");
			const { runId, projectId } = await start(taskId, "operation-1");
			await assert.rejects(store.deleteTask({ taskId }, context), invalid);
			await assert.rejects(store.deleteProject({ projectId }, context), invalid);
			await assert.rejects(store.deleteDevflow({ runId }, context), invalid);
			await assert.rejects(store.updateDevflow({ runId, testsTotal: 9 }, context), invalid);
			await store.stopManagedRun(stopping(runId, "operation-2"), context);
			await store.deleteProject({ projectId }, context);
		}),
	));

it("T125 lets a run wait for a provider, stop at once, and go on when one is there", () =>
	withFile(async (path) => {
		let waiting = "";
		await withHub(path, [], async ({ store, task, start, run }) => {
			assert.equal(store.snapshot.value.providerStatus.state, "unconfigured");
			const stopped = await start(await task("Stopped"), "operation-1");
			assert.equal(stopped.executionState, "awaiting_provider");
			await store.stopManagedRun(stopping(stopped.runId, "operation-2"), context);
			assert.equal(run(stopped.runId).executionState, "stopped");
			waiting = (await start(await task("Waiting"), "operation-3")).runId;
		});
		const provider = new Provider();
		await withHub(path, [provider], async ({ store, shows }) => {
			await shows(waiting, ({ executionState }) => executionState === "running");
			assert.equal(store.snapshot.value.providerStatus.displayName, "Robot");
			assert.deepEqual(provider.asked, ["start"], "the stopped one is never sent");
		});
	}));

it("T126 goes from a start over a gate to its end, each command sent once", () =>
	withFile((path) => {
		const provider = new Provider();
		return withHub(path, [provider], async (hub) => {
			const { store, task, start, shows } = hub;
			const run = await start(await task("Search"), "operation-1");
			const gate = await atGate(hub, provider, run, { currentStage: "plan", stageSummary: "Two tables" });
			assert.equal(gate.gateRevision, run.gateRevision + 1);
			assert.equal(gate.stages[0]?.summary, "Two tables");
			const { request } = provider.calls[0] ?? assert.fail("no start");
			assert.deepEqual(
				[request.goal, request.taskDescription, request.stopAfterDesign, request.ownerPersonId],
				["Up to the PR", "As said", true, OWNER],
			);
			const approval = decision(gate, "approve", "operation-2");
			await store.decideGate(approval, context);
			await store.decideGate(approval, context);
			await assert.rejects(store.decideGate(decision(gate, "approve", "operation-3"), context), invalid);
			await shows(run.runId, ({ executionState }) => executionState === "running");
			await quiet();
			assert.deepEqual(provider.asked, ["start", "approveDesign"]);
			provider.reports.set(run.dispatchId ?? "", { phase: "completed" });
			assert.equal((await shows(run.runId, (now) => now.gateStatus === "completed")).executionState, "completed");
		});
	}));

it("T126 sends a run back without letting it go on, and stops it", () =>
	withFile((path) => {
		const provider = new Provider();
		return withHub(path, [provider], async (hub) => {
			const { store, run: now, shows } = hub;
			const run = await hub.start(await hub.task("Search"), "operation-1");
			const gate = await atGate(hub, provider, run);
			await store.decideGate(decision(gate, "request_changes", "operation-2"), context);
			await quiet();
			assert.equal(now(run.runId).executionState, "changes_requested", "the old gate doesn't open again");
			assert.deepEqual(provider.asked, ["start", "requestChanges"]);
			provider.reports.set(run.dispatchId ?? "", { phase: "awaiting_approval", artifactDigest: "v2" });
			const revised = await shows(run.runId, ({ executionState }) => executionState === "awaiting_approval");
			assert.ok(revised.gateRevision > gate.gateRevision);
			await assert.rejects(store.decideGate(decision(gate, "approve", "operation-3"), context), invalid);
			await store.stopManagedRun(stopping(run.runId, "operation-4"), context);
			await store.stopManagedRun(stopping(run.runId, "operation-5"), context);
			await shows(run.runId, ({ executionState }) => executionState === "stopped");
			assert.deepEqual(provider.asked, ["start", "requestChanges", "stop"]);
		});
	}));

it("T123 passes no gate of a managed run with must-fix findings, override or not", () =>
	withFile((path) => {
		const provider = new Provider();
		return withHub(path, [provider], async (hub) => {
			const run = await hub.start(await hub.task("Search"), "operation-1");
			const gate = await atGate(hub, provider, run, { mustFixCount: 2 });
			const { personId, draft } = decision(gate, "approve", "operation-2");
			await assert.rejects(hub.store.decideGate({ personId, draft }, context), invalid);
			const forced = { ...draft, overrideMustFix: true };
			await assert.rejects(hub.store.decideGate({ personId, draft: forced }, context), invalid);
			const { gateRevision: _revision, ...unseen } = draft;
			await assert.rejects(hub.store.decideGate({ personId, draft: unseen }, context), invalid);
			await quiet();
			assert.deepEqual(provider.asked, ["start"]);
		});
	}));

it("T127 works on one run at a time, the oldest first", () =>
	withFile((path) => {
		const provider = new Provider();
		return withHub(path, [provider], async (hub) => {
			const tasks = [await hub.task("First"), await hub.task("Second")] as const;
			const first = await hub.start(tasks[0], "operation-1");
			await sleep(2, context);
			const second = await hub.start(tasks[1], "operation-2");
			await atGate(hub, provider, first);
			await quiet();
			assert.equal(hub.run(second.runId).executionState, "queued");
			assert.deepEqual(provider.asked, ["start"]);
			await hub.store.stopManagedRun(stopping(first.runId, "operation-3"), context);
			await hub.shows(second.runId, ({ executionState }) => executionState === "running");
			assert.deepEqual(provider.asked, ["start", "stop", "start"]);
		});
	}));

it("T127 sends nothing while there are two providers, or for one who is no owner any more", () =>
	withFile(async (path) => {
		const providers = [new Provider("robot"), new Provider("other")] as const;
		let queued = "";
		await withHub(path, providers, async ({ store, task, start, run }) => {
			assert.equal(store.snapshot.value.providerStatus.state, "conflict");
			queued = (await start(await task("Search"), "operation-1")).runId;
			await quiet();
			assert.equal(run(queued).executionState, "queued");
		});
		assert.deepEqual([...providers[0].calls, ...providers[1].calls], []);
		const [provider] = providers;
		await withHub(path, [provider], async (hub) => {
			await hub.shows(queued, ({ executionState }) => executionState === "running");
			await hub.store.stopManagedRun(stopping(queued as DevflowRunId, "operation-2"), context);
			await hub.shows(queued, ({ executionState }) => executionState === "stopped");
			hub.setOwner(false);
			const { runId } = await hub.start(await hub.task("Login"), "operation-3");
			const failed = await hub.shows(runId, ({ executionState }) => executionState === "failed");
			assert.match(failed.lastError ?? "", /no owner/);
		});
		assert.deepEqual(provider.asked, ["start", "stop"]);
	}));

it("T127 asks after a start that a restart cut off, and never sends it again", () =>
	withFile(async (path) => {
		const provider = new Provider();
		const never = new Promise<never>(() => {});
		provider.answer = () => never;
		const cut = async (title: string, operationId: string) => {
			let run: DevflowRun | undefined;
			await withHub(path, [provider], async (hub) => {
				const before = provider.calls.length;
				run = await hub.start(await hub.task(title), operationId);
				while (provider.calls.length === before) await sleep(5, context);
				assert.equal(hub.run(run.runId).executionState, "dispatching");
			});
			return run ?? assert.fail("no run");
		};
		const taken = await cut("Taken", "operation-1");
		provider.reports.set(taken.dispatchId ?? "", { phase: "running" });
		await withHub(path, [provider], async (hub) => {
			const run = await hub.shows(taken.runId, ({ executionState }) => executionState === "running");
			assert.equal(run.externalRunId, `run-of-${taken.dispatchId}`);
			provider.reports.set(taken.dispatchId ?? "", { phase: "completed" });
			await hub.shows(taken.runId, ({ executionState }) => executionState === "completed");
		});
		const lost = await cut("Lost", "operation-2");
		await withHub(path, [provider], async (hub) => {
			await hub.shows(lost.runId, ({ executionState }) => executionState === "failed");
		});
		assert.deepEqual(provider.asked, ["start", "start"]);
	}));

it("T127 tries again what the provider refused for now, and gives up in the end", () =>
	withFile((path) => {
		const provider = new Provider();
		provider.answer = () => ({ kind: "rejected", reason: "busy", retryable: true });
		return withHub(path, [provider], async (hub) => {
			const { runId } = await hub.start(await hub.task("Search"), "operation-1");
			const failed = await hub.shows(runId, ({ executionState }) => executionState === "failed");
			assert.equal(failed.lastError, "busy");
			assert.deepEqual(provider.asked, ["start", "start", "start"]);
		});
	}));

it("T127 waits for no answer for ever, and leaves the owner able to stop the run", () =>
	withFile((path) => {
		const provider = new Provider();
		provider.answer = (method) => (method === "start" ? new Promise<never>(() => {}) : undefined);
		const work = async (hub: Hub) => {
			const run = await hub.start(await hub.task("Search"), "operation-1");
			provider.reports.set(run.dispatchId ?? "", { phase: "running" });
			await hub.shows(run.runId, ({ executionState }) => executionState === "running");
			await hub.store.stopManagedRun(stopping(run.runId, "operation-2"), context);
			await hub.shows(run.runId, ({ executionState }) => executionState === "stopped");
			assert.deepEqual(provider.asked, ["start", "stop"]);
		};
		return withHub(path, [provider], work, { everyMs: 20, callMs: 50 });
	}));
