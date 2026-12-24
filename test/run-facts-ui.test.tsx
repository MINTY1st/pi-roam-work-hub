import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { invalid } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { gateInputOf } from "../src/domain/inbox-logic.ts";
import { prLinksOf } from "../src/domain/pr-sync.ts";
import type { DevflowRun, PrSyncSnapshot } from "../src/own.ts";
import { GateApprovalForm, type GateApprovalFormProps } from "../src/web/inbox-request-form.tsx";
import {
	aHub,
	aProject,
	aRun,
	aTask,
	closed,
	has,
	hub,
	hubCalls,
	opened,
	RUN,
	SidePaneAlone,
	task,
} from "./web-kit.tsx";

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
	await waitFor(() =>
		assert.ok(Array.from(document.forms).some((form) => form.textContent.includes("Approve & continue"))),
	);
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

function inbox(run: DevflowRun, status: GateApprovalFormProps["status"]) {
	const props: GateApprovalFormProps = {
		request: "request-1" as GateApprovalFormProps["request"],
		workspace: ids.workspace("home"),
		place: "Home",
		openSheet: () => {},
		input: gateInputOf(run, project),
		why: "",
		asker: "Plugin",
		mine: undefined,
		progress: { answered: 0, declined: 0, of: 1 },
		compact: false,
		status,
		canAnswer: status === "open",
		pending: false,
		failed: false,
		refreshing: false,
		draft: undefined,
		setDraft: () => {},
		answer: async () => {},
		decline: async () => {},
	};
	return <GateApprovalForm {...props} />;
}

for (const place of ["drawer", "side pane", "Pi Roam inbox"]) {
	it(`T241 the ${place} presents the same facts just before the gate and reports a single failed sync`, async () => {
		const run = atGate();
		const node =
			place === "Pi Roam inbox" ? inbox(run, "open") : <SidePaneAlone start={{ tab: "gates", scope: "all" }} />;
		const page = await opened(snapshot(run), {
			...(place === "drawer" ? {} : { address: "/", node }),
			answers: () => {
				throw invalid("args", "Sync refused");
			},
		});
		if (place === "drawer") fireEvent.click(await page.screen.findByRole("button", { name: "Task one" }));
		const strip = await beforeGate();
		assert.equal(strip.querySelectorAll("[data-hub-fact]").length, 3);
		fireEvent.click(within(strip).getByRole("button", { name: "Sync PR / CI" }));
		await waitFor(() => assert.deepEqual(hubCalls(page), [["syncPrStatus", { runId: RUN }]]));
		await waitFor(() => assert.match(strip.textContent ?? "", /Sync refused/));
	});
}
it("T241 a past Pi Roam request has no live run facts", async () => {
	const run = atGate();
	await opened(snapshot(run), { address: "/", node: inbox(run, "resolved") });
	await waitFor(() => assert.ok(has('[data-hub-gate-request="resolved"]')));
	assert.equal(has(FACTS), false);
});

it("T242 findings still block a managed gate and require an explicit override at a manual one", async () => {
	const managed = await approval(atGate({ mustFixCount: 1 }));
	await beforeGate();
	const approve = () => within(document.body).getByRole<HTMLButtonElement>("button", { name: "Approve & continue" });
	assert.ok(approve().disabled);
	assert.equal(managed.screen.queryAllByRole("checkbox").length, 0);
	fireEvent.click(approve());
	assert.deepEqual(hubCalls(managed), []);
	await closed();
	const manual = await approval(atGate({ managed: false, executionState: "manual", mustFixCount: 1 }));
	await beforeGate();
	assert.ok(approve().disabled);
	fireEvent.click(manual.screen.getByRole("checkbox", { name: "Approve although must-fix findings are left" }));
	await waitFor(() => assert.equal(approve().disabled, false));
	assert.deepEqual(hubCalls(manual), []);
});

it("T242 inspecting the strip never decides a gate; only approval submits its revision and operation once", async () => {
	const page = await approval(atGate());
	const strip = await beforeGate();
	const copied: string[] = [];
	Object.defineProperty(navigator, "clipboard", {
		configurable: true,
		value: { writeText: async (value: string) => void copied.push(value) },
	});
	for (const copy of within(strip).getAllByRole("button", { name: /^Copy/ })) {
		copy.style.setProperty("--semantic-duration-confirmation", "1s");
		fireEvent.click(copy);
	}
	await waitFor(() => assert.deepEqual(copied, [atGate().branch, prUrl]));
	for (const link of within(strip).getAllByRole("link")) {
		link.addEventListener("click", (event) => event.preventDefault(), { once: true });
		fireEvent.click(link);
	}
	fireEvent.click(within(strip).getByRole("button", { name: "Sync PR / CI" }));
	await waitFor(() => assert.deepEqual(hubCalls(page), [["syncPrStatus", { runId: RUN }]]));
	fireEvent.click(page.screen.getByRole("button", { name: "Request changes" }));
	await page.screen.findByText("Write what has to change.");
	assert.equal(hubCalls(page).length, 1);
	fireEvent.change(page.screen.getByLabelText(/^Note/), { target: { value: " Checked " } });
	await waitFor(() => assert.equal(page.screen.queryAllByText("Write what has to change.").length, 0), {
		timeout: 3000,
	});
	fireEvent.click(page.screen.getByRole("button", { name: "Approve & continue" }));
	await waitFor(() => assert.equal(hubCalls(page).length, 2), { timeout: 3000 });
	const draft = hubCalls(page)[1]?.[1];
	assert.ok(
		draft !== null && typeof draft === "object" && "operationId" in draft && typeof draft.operationId === "string",
	);
	assert.match(draft.operationId, /^[A-Za-z0-9][A-Za-z0-9._-]{7,127}$/);
	assert.deepEqual(hubCalls(page)[1], [
		"decideGate",
		{
			runId: RUN,
			action: "approve",
			stage: "design",
			gateRevision: 3,
			operationId: draft.operationId,
			note: "Checked",
		},
	]);
});

it("T243 the board keeps the state and compact PR chips rather than the full approval strip", async () => {
	await opened(snapshot(atGate()));
	const card = '[data-hub-task="one"]';
	await waitFor(
		() =>
			assert.equal(one(`${card} [data-hub-execution-state="awaiting_approval"]`)?.textContent, "Awaiting approval"),
		{ timeout: 5000 },
	);
	const chips = one(`${card} [data-hub-execution-state] + span[data-hub-pr="synced"]`);
	assert.ok(chips);
	assert.deepEqual(
		Array.from(
			chips.querySelectorAll(':scope > [data-hub-pr-fact][data-density="compact"][data-variant="soft"]'),
			(chip) => [chip.textContent, chip.getAttribute("data-semantic")],
		),
		[
			["PR Open", "neutral"],
			["CI Failing", "negative"],
			["Merge conflict", "negative"],
		],
	);
	assert.equal(has(`${card} ${FACTS}`), false);
});
