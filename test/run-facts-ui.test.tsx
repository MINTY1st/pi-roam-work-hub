import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { waitFor, within } from "@testing-library/dom";
import { prLinksOf } from "../src/domain/pr-sync.ts";
import type { DevflowRun, PrSyncSnapshot } from "../src/own.ts";
import { aHub, aProject, aRun, aTask, closed, has, hub, opened, RUN, task } from "./web-kit.tsx";

afterEach(closed);
const FACTS = "[data-hub-run-facts]";
const project = aProject();
const prUrl = "https://github.com/o/r/pull/12";
const prSync: PrSyncSnapshot = {
	status: "synced",
	prState: "open",
	ciStatus: "failing",
	checksPassed: 4,
	checksTotal: 6,
	checksPending: 1,
	checksFailed: 1,
	mergeConflict: "conflicting",
	checkedAtMs: Date.UTC(2026, 11, 25),
};
const atGate = (more: Partial<DevflowRun> = {}) =>
	aRun({
		taskId: task("one"),
		managed: true,
		gateStatus: "awaiting_approval",
		executionState: "awaiting_approval",
		gateRevision: 3,
		baseBranch: "main",
		repoKey: "search",
		sessionId: "indexer",
		prUrl,
		prSync,
		...more,
	});
const snapshot = (run: DevflowRun) => aHub({ projects: [project], tasks: [aTask("one")], devflows: [run] });
const approval = (run: DevflowRun) => opened(snapshot(run), { route: { view: "devflow", runId: RUN } });
const one = (selector: string) => document.querySelector<HTMLElement>(selector);
const fact = (part: string) => one(`${FACTS} [data-hub-fact="${part}"]`);
async function beforeGate() {
	await waitFor(() => assert.ok(one("form")?.textContent?.includes("Approve & continue")));
	const strip = one(FACTS);
	assert.ok(strip);
	assert.equal(strip.nextElementSibling?.tagName, "FORM");
	return strip;
}

it("T238 immediately before approval the owner sees and can copy branch and PR, inspect CI and refresh", async () => {
	await approval(atGate());
	const strip = await beforeGate();
	assert.ok(strip.querySelector('dl[aria-label="Run details"]'));
	const branch = fact("branch");
	const pull = fact("pr");
	const checks = fact("ci");
	assert.ok(branch && pull && checks);
	assert.match(branch.textContent ?? "", /main ← devflow\/index.*search/);
	assert.ok(within(branch).getByRole("button", { name: "Copy branch name" }));
	assert.match(pull.textContent ?? "", /PR Open/);
	assert.equal(within(pull).getByRole("link", { name: "Open #12" }).getAttribute("href"), prUrl);
	assert.equal(within(pull).getByRole("link", { name: "Diff" }).getAttribute("href"), `${prUrl}/files`);
	assert.ok(within(pull).getByRole("button", { name: "Copy pull request URL" }));
	assert.match(checks.textContent ?? "", /CI Failing/);
	assert.match(checks.textContent ?? "", /4 passed · 1 failed · 1 pending \/ 6/);
	assert.match(checks.textContent ?? "", /Merge conflict/);
	assert.equal(within(checks).getByRole("link", { name: "Checks" }).getAttribute("href"), `${prUrl}/checks`);
	assert.match(strip.textContent ?? "", /Checked /);
	assert.ok(within(strip).getByRole("button", { name: "Sync PR / CI" }));
	assert.match(within(strip).getByRole("link", { name: "Open session" }).getAttribute("href") ?? "", /indexer/);
});

it("T239 missing evidence leaves no empty rows, unsafe URL, sync button or placeholder strip", async () => {
	const bare = { branch: "", prSync: null, prUrl: null, sessionId: null };
	await approval(atGate({ ...bare, prUrl }));
	const strip = await beforeGate();
	assert.equal(has('[data-hub-fact="branch"]'), false);
	assert.equal(has('[data-hub-fact="ci"]'), false);
	assert.equal(has('[data-hub-fact="pr"] [data-hub-pr-fact]'), false);
	assert.doesNotMatch(strip.textContent ?? "", /Checked/);
	for (const [index, address] of [null, "http://github.com/o/r/pull/1", "javascript:alert(1)"].entries()) {
		const branch = `feature-${index}`;
		hub.set(snapshot(atGate({ ...bare, branch, baseBranch: null, prUrl: address })));
		await waitFor(() => assert.equal(fact("branch")?.querySelector("code")?.textContent, branch));
		assert.equal(has('[data-hub-fact="pr"]'), false);
		assert.doesNotMatch(one(FACTS)?.textContent ?? "", /Sync PR/);
	}
	hub.set(snapshot(atGate({ ...bare, sessionId: "available" })));
	await waitFor(() => assert.match(one(FACTS)?.textContent ?? "", /Open session/));
	assert.equal(has("[data-hub-fact]"), false);
	hub.set(snapshot(atGate(bare)));
	await waitFor(() => assert.equal(has(FACTS), false));
});

it("T239 a failed sync explains why in the PR row and does not report a CI result", async () => {
	const reasons = {
		unavailable: "gh CLI unavailable",
		unauthenticated: "gh CLI not signed in",
		error: "PR sync failed",
	};
	await approval(atGate());
	await beforeGate();
	for (const status of ["unavailable", "unauthenticated", "error"] as const) {
		hub.set(snapshot(atGate({ prSync: { ...prSync, status } })));
		await waitFor(() => assert.equal(fact("pr")?.querySelector("[data-hub-pr-fact]")?.textContent, reasons[status]));
		assert.equal(has('[data-hub-fact="ci"]'), false);
	}
});

it("T240 only GitHub PRs get canonical diff and check links; all outside links are isolated", async () => {
	const other = "https://git.example.org/o/r/pull/12";
	await approval(atGate({ prUrl: other }));
	const strip = await beforeGate();
	const external = () => Array.from(strip.querySelectorAll<HTMLAnchorElement>('a[href^="https:"]'));
	const addresses = () =>
		external().map((link) => {
			assert.equal(link.target, "_blank");
			assert.equal(link.rel, "noopener noreferrer");
			return link.href;
		});
	assert.deepEqual(addresses(), [other]);
	assert.equal(within(strip).getByRole("link", { name: "Open pull request" }).getAttribute("href"), other);
	const address = `${prUrl}/`;
	const links = prLinksOf(address);
	assert.ok(links);
	hub.set(snapshot(atGate({ prUrl: address })));
	await waitFor(() => assert.deepEqual(addresses(), [links.pull, links.files, links.checks]));
});
