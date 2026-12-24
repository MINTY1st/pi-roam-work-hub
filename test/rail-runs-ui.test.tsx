import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { waitFor } from "@testing-library/dom";
import type { DevflowRunId } from "../src/contract.ts";
import type { DevflowRun } from "../src/own.ts";
import { hubPath } from "../src/web/hub-kit.tsx";
import { aHub, aRun, closed, opened, Rail } from "./web-kit.tsx";

afterEach(closed);
const GROUP = "[data-hub-rail-runs]";
const ROW = "[data-hub-rail-run]";
const rows = () => Array.from(document.querySelectorAll<HTMLElement>(ROW));
const rail = { address: "/", node: <Rail part="rail-runs" /> };
const runNamed = (title: string, more: Partial<DevflowRun> = {}) =>
	aRun({ title, runId: title as DevflowRunId, ...more });
const expectRows = (count: number) => waitFor(() => assert.equal(rows().length, count), { timeout: 3000 });

it("T232 the rail body orders active runs by urgency and names each destination and state", async () => {
	const devflows = [
		runNamed("Index"),
		runNamed("Merge", { managed: true, executionState: "failed" }),
		runNamed("Search", { gateStatus: "changes_requested" }),
		runNamed("Review", { gateStatus: "awaiting_approval" }),
	];
	await opened(aHub({ devflows }), rail);
	await expectRows(4);
	const group = document.querySelector(GROUP);
	assert.equal(group?.closest("[data-rail]")?.getAttribute("data-rail"), "body");
	assert.equal(group?.closest("[data-rail]")?.getAttribute("data-rail-order"), "30");
	assert.equal(group?.closest("[data-rail]")?.hasAttribute("data-rail-title"), false);
	assert.ok(group?.textContent?.startsWith("Work Hub"));
	const statuses = ["Awaiting approval", "Changes requested", "Failed", "Running"];
	for (const [index, row] of rows().entries()) {
		const run = devflows.toReversed()[index];
		assert.ok(run);
		assert.equal(row.dataset.hubRailRun, run.runId);
		assert.equal(row.querySelector("a")?.getAttribute("href"), hubPath({ view: "devflow", runId: run.runId }));
		assert.equal(row.querySelector("a")?.getAttribute("aria-label"), `${run.title}, ${statuses[index]}`);
		assert.equal(row.querySelector('[data-density="compact"]')?.textContent, statuses[index]);
	}
});
