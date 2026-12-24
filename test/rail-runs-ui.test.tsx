import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { useLayoutEffect } from "react";
import type { DevflowRunId } from "../src/contract.ts";
import type { DevflowRun, PrSyncSnapshot } from "../src/own.ts";
import { WorkHubRemote } from "../src/own.ts";
import { hubPath, useOwnedHub } from "../src/web/hub-kit.tsx";
import workHubWeb from "../src/web.tsx";
import { admission, aHub, aRun, askedForHub, closed, has, hub, hubCalls, opened, Rail } from "./web-kit.tsx";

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

const prUrl = "https://github.com/o/r/pull/12";
const prSync: PrSyncSnapshot = {
	status: "synced",
	prState: "open",
	ciStatus: "failing",
	checksPassed: 5,
	checksTotal: 6,
	checksPending: 0,
	checksFailed: 1,
	mergeConflict: "conflicting",
	checkedAtMs: 1,
};
const active = runNamed("Index", { sessionId: "linked-session", prUrl, prSync });
it("T233 the rail shows only real branch, pull request, checks and session facts", async () => {
	const devflows = [
		active,
		runNamed("Empty", { branch: "", prUrl: "http://example.org", sessionId: "../bad" }),
		runNamed("Pending", { branch: "", prSync: { ...prSync, checksTotal: 0, ciStatus: "pending", isDraft: true } }),
		runNamed("Unsynced", { branch: "", prUrl }),
	];
	await opened(aHub({ devflows }), rail);
	await expectRows(4);
	const [full, empty, pending, unsynced] = rows();
	assert.ok(full && empty && pending && unsynced);
	assert.equal(full.querySelector("code")?.textContent, active.branch);
	assert.equal(full.querySelector("code")?.title, active.branch);
	assert.ok(within(full).getByRole("button", { name: "Copy branch name" }));
	assert.match(full.textContent ?? "", /PR Open.*CI 5\/6/);
	assert.ok(within(full).getByLabelText("Merge conflict"));
	const link = within(full).getByRole("link", { name: "Open pull request" });
	assert.equal(link.getAttribute("href"), prUrl);
	assert.equal(link.getAttribute("target"), "_blank");
	assert.equal(link.getAttribute("rel"), "noopener noreferrer");
	assert.match(within(full).getByRole("link", { name: "Open session" }).getAttribute("href") ?? "", /linked-session/);
	assert.equal(empty.children.length, 1);
	assert.equal(empty.querySelectorAll("a,button").length, 1);
	assert.match(pending.textContent ?? "", /PR Draft.*CI Running/);
	assert.equal(pending.querySelectorAll("a,button,code").length, 1);
	assert.equal(unsynced.querySelectorAll("a").length, 2);
	assert.doesNotMatch(unsynced.textContent ?? "", /PR|CI/);
	assert.doesNotMatch(document.querySelector(GROUP)?.textContent ?? "", /—|不明|N\/A/);
});

it("T234 an empty group takes no space and five active runs leave a link for the rest", async () => {
	const devflows = Array.from({ length: 7 }, (_, index) => runNamed(`run-${index}`));
	await opened(aHub({ devflows }), { ...rail, language: "ja" });
	await expectRows(5);
	const more = document.querySelector(`${GROUP} a[href="${hubPath({ view: "devflow", runId: null })}"]`);
	assert.equal(more?.textContent, "ほか 2 件");
	hub.set(
		aHub({
			devflows: [
				runNamed("Stopped", { managed: true, executionState: "stopped" }),
				runNamed("Done", { gateStatus: "completed" }),
			],
		}),
	);
	await waitFor(() => assert.equal(has(GROUP), false));
	hub.set(aHub({ devflows: [active] }));
	await expectRows(1);
	hub.set(aHub());
	await waitFor(() => assert.equal(has(GROUP), false));
	assert.equal(document.querySelector('[data-rail="body"]')?.textContent, "");
});

it("T235 the rail follows a gate, synchronized checks and completion without navigation", async () => {
	const run = runNamed("Search");
	await opened(aHub({ devflows: [run] }), rail);
	await expectRows(1);
	assert.match(rows()[0]?.textContent ?? "", /Running/);
	assert.doesNotMatch(rows()[0]?.textContent ?? "", /PR|CI/);
	const waiting = { ...run, gateStatus: "awaiting_approval" as const };
	hub.set(aHub({ devflows: [waiting] }));
	await waitFor(() => assert.equal(rows()[0]?.dataset.tone, "warning"));
	assert.match(rows()[0]?.textContent ?? "", /Awaiting approval/);
	hub.set(aHub({ devflows: [{ ...waiting, prUrl, prSync }] }));
	await waitFor(() => assert.match(rows()[0]?.textContent ?? "", /PR Open.*CI 5\/6/));
	hub.set(aHub({ devflows: [{ ...run, gateStatus: "completed" }] }));
	await expectRows(0);
	assert.equal(has(GROUP), false);
});

const holdCount = (page: PageStandIns) =>
	page.frames.holds().filter(({ contract }) => contract === WorkHubRemote.name).length;
it("T236 the rail and entry share the owner's hold and disappear if access is withdrawn", async () => {
	const snapshot = aHub({ devflows: [active] });
	const guest = await opened(snapshot, { ...rail, owner: false });
	assert.equal(askedForHub(guest), false);
	assert.equal(has(GROUP), false);
	await closed();
	const entry = await opened(snapshot, { address: "/", node: <Rail /> });
	await waitFor(() => assert.ok(has("[data-rail] a")));
	const baseline = holdCount(entry);
	assert.ok(baseline > 0);
	await closed();
	const page = await opened(snapshot, {
		address: "/",
		node: (
			<>
				<Rail />
				{rail.node}
			</>
		),
	});
	await expectRows(1);
	assert.equal(holdCount(page), baseline);
	admission.set(false);
	await waitFor(() => assert.equal(has(GROUP), false));
	assert.equal(has("[data-rail] a"), false);
});

function HoldProbe({ reads }: { readonly reads: Map<string, boolean> }) {
	const { hold, me } = useOwnedHub();
	useLayoutEffect(() => {
		if (me !== undefined) reads.set(hold.kind, has(GROUP));
	}, [me, hold.kind, reads]);
	return <span data-probe={me === undefined ? "unresolved" : hold.kind} />;
}

it("T236 unresolved, loading and failed holds never draw a rail group", async () => {
	const page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner: true },
			builtIns: ["things", "transcript", "coding", "preferences"],
			facets: [{ name: "minty.work-hub", facet: workHubWeb }],
		},
		context,
	);
	try {
		page.frames.gate("");
		const reads = new Map<string, boolean>();
		page.render(
			<>
				<HoldProbe reads={reads} />
				{rail.node}
			</>,
		);
		await waitFor(() => assert.ok(page.frames.held().length > 0));
		assert.ok(has('[data-probe="unresolved"]'));
		assert.equal(has(GROUP), false);
		assert.equal(askedForHub(page), false);
		page.behavior.failHolds(WorkHubRemote, "Hub unavailable");
		page.frames.release();
		await waitFor(() => assert.ok(has('[data-probe="failed"]')));
		assert.equal(reads.get("loading"), false);
		assert.equal(has(GROUP), false);
	} finally {
		await page.close(context);
	}
	assert.deepEqual(page.errors, []);
});

it("T237 rail copies and visits are read-only, with Pi Roam still responsible for the session tree", async () => {
	const page = await opened(aHub({ devflows: [active] }), rail);
	await expectRows(1);
	const row = rows()[0];
	assert.ok(row);
	const copied: string[] = [];
	Object.defineProperty(navigator, "clipboard", {
		configurable: true,
		value: { writeText: async (value: string) => void copied.push(value) },
	});
	const copy = within(row).getByRole("button", { name: "Copy branch name" });
	copy.style.setProperty("--semantic-duration-confirmation", "1s");
	fireEvent.click(copy);
	await waitFor(() => assert.deepEqual(copied, [active.branch]));
	const links = within(row).getAllByRole("link");
	assert.equal(links.length, 3);
	for (const link of links) {
		link.addEventListener("click", (event) => event.preventDefault(), { once: true });
		fireEvent.click(link);
	}
	assert.equal(row.querySelectorAll("a button,button a,a a").length, 0);
	assert.deepEqual(hubCalls(page), []);
	const published = globSync("src/**/*.{ts,tsx}")
		.map((path) => readFileSync(path, "utf8"))
		.join("\n");
	assert.doesNotMatch(published, /\b(?:RailView|RailRowView|RailFootView|CodingRailRows|CodingRailActions)\b/);
	assert.equal(published.match(/\bcomponentOf\s*\(/g)?.length, 1);
	assert.match(published, /componentOf\(AnswerFoot,/);
});
