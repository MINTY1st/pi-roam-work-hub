// What a decision on a run rests on, in one place just before its gate: its branch, its pull request and its checks.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { invalid } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { within } from "@testing-library/dom";
import { gateInputOf } from "../src/domain/inbox-logic.ts";
import { prLinksOf } from "../src/domain/pr-sync.ts";
import type { DevflowRun } from "../src/own.ts";
import { GateApprovalForm, type GateApprovalFormProps } from "../src/web/inbox-request-form.tsx";
import { becomes, drawn, SYNCED } from "./board-page-kit.ts";
import { aHub, aProject, aRun, aTask, closed, has, hubCalls, opened, SidePaneAlone, task } from "./web-kit.tsx";

afterEach(closed);

const PR = "https://github.com/example/search/pull/128";
const STRIP = "[data-hub-run-facts]";
const CHECKED = {
	...SYNCED,
	ciStatus: "failing",
	mergeConflict: "conflicting",
	...{ checksPassed: 4, checksFailed: 1, checksPending: 1, checksTotal: 6 },
} as const;
const waiting = (more: Partial<DevflowRun> = {}) =>
	aRun({ managed: true, executionState: "awaiting_approval", gateStatus: "awaiting_approval", ...more });
const FULL = waiting({
	taskId: task("one"),
	branch: "feat/pay-v2",
	baseBranch: "main",
	prUrl: PR,
	prSync: CHECKED,
	sessionId: "session-1",
	gateRevision: 3,
});
const hubOf = (...devflows: DevflowRun[]) =>
	aHub({ projects: [aProject()], tasks: [aTask("one", { column: "in_progress" })], devflows });
const INBOX = { view: "devflow", runId: null } as const;
type Opening = Parameters<typeof opened>[1];

const card = async (run: DevflowRun, opening: Opening = {}) => {
	const page = await opened(hubOf(run), { route: INBOX, ...opening });
	await becomes(() => has("[data-hub-run]"), true);
	return page;
};
const strip = () => document.querySelector<HTMLElement>(STRIP);
const fact = (name: string) => strip()?.querySelector<HTMLElement>(`[data-hub-fact="${name}"]`) ?? null;
const words = (name: string) => fact(name)?.textContent ?? null;
const links = () =>
	[...(strip()?.querySelectorAll("a") ?? [])].map((link) => [link.textContent, link.getAttribute("href")]);
const isBeforeGate = () => strip()?.nextElementSibling?.querySelector("textarea") !== null && strip() !== null;
const button = (name: string) => within(strip() ?? document.body).queryByRole("button", { name });

test("T238 a waiting run's card has its branch, pull request, checks and what they were asked, just before its gate", async () => {
	await card(FULL);
	assert.ok(isBeforeGate());
	assert.ok(strip()?.querySelector('dl[aria-label="Branch, pull request and checks"]'));
	assert.match(words("branch") ?? "", /main ← feat\/pay-v2/);
	assert.ok(button("Copy branch name"));
	assert.match(words("pr") ?? "", /PR Open.*Open #128.*Diff/);
	assert.ok(button("Copy pull request URL"));
	assert.match(words("ci") ?? "", /CI Failing.*4 passed · 1 failed · 1 running \/ 6.*Checks.*Merge conflict/);
	assert.match(strip()?.textContent ?? "", /Checked .*Sync PR \/ CI.*Open session/);
	assert.ok(button("Sync PR / CI"));
});

test("T239 what isn't known has no row, chip or button, and a run with nothing to say no strip", async () => {
	const shown = async (more: Partial<DevflowRun>) => {
		await card({ ...FULL, ...more });
		const rows = ["branch", "pr", "ci"].filter((name) => fact(name) !== null);
		const chips = [...(strip()?.querySelectorAll("[data-hub-pr-fact]") ?? [])].map((chip) => chip.textContent);
		const isSyncable = strip() !== null && button("Sync PR / CI") !== null;
		const isChecked = strip()?.textContent?.includes("Checked ") ?? false;
		await closed();
		return { rows, chips, isSyncable, isChecked };
	};
	const chips = ["PR Open", "CI Failing", "Merge conflict"];
	assert.deepEqual(await shown({ branch: "" }), { rows: ["pr", "ci"], chips, isSyncable: true, isChecked: true });
	for (const prUrl of [null, "http://github.com/example/search/pull/128"]) {
		const without = { rows: ["branch"], chips: [], isSyncable: false, isChecked: false };
		assert.deepEqual(await shown({ prUrl, prSync: null }), without);
	}
	assert.deepEqual(await shown({ prSync: null }), {
		rows: ["branch", "pr"],
		chips: [],
		isSyncable: true,
		isChecked: false,
	});
	for (const [status, chip] of [
		["unavailable", "gh CLI unavailable"],
		["unauthenticated", "gh CLI not signed in"],
		["error", "PR sync failed"],
	] as const) {
		const silent = await shown({ prSync: { ...CHECKED, status } });
		assert.deepEqual(silent, { rows: ["branch", "pr"], chips: [chip], isSyncable: true, isChecked: true });
	}
	await card({ ...FULL, branch: "", prUrl: null, prSync: null, sessionId: null });
	assert.equal(has(STRIP), false);
});

test("T240 only a pull request on github.com has links to its diff and checks, and all of them open a tab of their own", async () => {
	await card(FULL);
	const made = prLinksOf(PR);
	assert.ok(made);
	const [pull, files, checks] = links();
	assert.deepEqual(
		[pull, files, checks],
		[
			["Open #128", made.pull],
			["Diff", made.files],
			["Checks", made.checks],
		],
	);
	const external = () => [...(strip()?.querySelectorAll('a[href^="https:"]') ?? [])];
	const isApart = (link: Element) =>
		link.getAttribute("target") === "_blank" && link.getAttribute("rel") === "noopener noreferrer";
	assert.deepEqual([external().length, external().every(isApart)], [3, true]);
	await closed();
	const elsewhere = "https://git.example.com/search/pull/128";
	await card({ ...FULL, prUrl: elsewhere, sessionId: null });
	assert.deepEqual(links(), [["Open pull request", elsewhere]]);
	assert.ok(external().every(isApart));
});

const REQUEST = "request-1" as GateApprovalFormProps["request"];
const formProps = (run: DevflowRun): GateApprovalFormProps => ({
	...{ request: REQUEST, workspace: ids.workspace("home"), place: "Home", openSheet: () => {} },
	...{ input: gateInputOf(run, aProject()), why: "", asker: "Plugin", mine: undefined },
	...{ progress: { answered: 0, declined: 0, of: 1 }, compact: false, status: "open", canAnswer: true },
	...{ pending: false, failed: false, refreshing: false, draft: undefined, setDraft: () => {} },
	...{ answer: async () => {}, decline: async () => {} },
});

type Place = { readonly name: string; readonly open: (answers: () => unknown) => Promise<PageStandIns> };
const PLACES: readonly Place[] = [
	{
		name: "a task's drawer",
		open: async (answers) => {
			const page = await opened(hubOf(FULL), { answers });
			await page.user.click(await page.screen.findByRole("button", { name: "Task one" }));
			return page;
		},
	},
	{
		name: "the pane beside a chat",
		open: (answers) =>
			opened(hubOf(FULL), { answers, address: "/", node: <SidePaneAlone start={{ tab: "gates" }} /> }),
	},
	{
		name: "Pi Roam's inbox",
		open: (answers) =>
			opened(hubOf(FULL), { answers, address: "/", node: <GateApprovalForm {...formProps(FULL)} /> }),
	},
];

for (const { name, open } of PLACES)
	test(`T241 ${name} has the same strip just before the gate, and its button asks gh once and says a refusal`, async () => {
		const page = await open(() => {
			throw invalid("args", "No such run");
		});
		await becomes(() => has(STRIP), true);
		assert.ok(isBeforeGate());
		assert.deepEqual([fact("branch"), fact("pr"), fact("ci")].includes(null), false);
		const sync = button("Sync PR / CI");
		assert.ok(sync);
		await page.user.click(sync);
		await becomes(() => strip()?.textContent?.includes("No such run") ?? false, true);
		assert.deepEqual(hubCalls(page), [["syncPrStatus", { runId: FULL.runId }]]);
	});

test("T241 a request of the past has no strip", async () => {
	const past = { ...formProps(FULL), status: "closed" } as const;
	await opened(hubOf(FULL), { address: "/", node: <GateApprovalForm {...past} /> });
	await drawn();
	assert.equal(has(STRIP), false);
});

test("T242 the strip changes nothing of the gate: what blocks it, what it asks for and what it sends", async () => {
	const press = async (page: PageStandIns, name: string) => {
		await page.user.click(page.screen.getByRole("button", { name }));
		await drawn();
	};
	const approval = (page: PageStandIns) =>
		page.screen.getByRole<HTMLButtonElement>("button", { name: "Approve & continue" });
	const blocked = await card({ ...FULL, mustFixCount: 2 });
	assert.deepEqual([approval(blocked).disabled, blocked.screen.queryAllByRole("checkbox").length], [true, 0]);
	await closed();

	const manual = await card({ ...FULL, managed: false, executionState: "manual", mustFixCount: 2 });
	assert.equal(approval(manual).disabled, true);
	await manual.user.click(manual.screen.getByRole("checkbox"));
	await becomes(() => approval(manual).disabled, false);
	await closed();

	const refused = await card(FULL);
	await press(refused, "Request changes");
	assert.ok(document.body.textContent?.includes("Write what has to change."));
	assert.deepEqual(hubCalls(refused), []);
	await closed();

	const page = await card(FULL);
	// How long a copy button says "Copied" comes from Elanor's CSS, which the page tests don't load.
	for (const copy of strip()?.querySelectorAll<HTMLElement>('button[aria-label^="Copy "]') ?? [])
		copy.style.setProperty("--semantic-duration-confirmation", "2s");
	await press(page, "Copy branch name");
	await press(page, "Copy pull request URL");
	await press(page, "Sync PR / CI");
	assert.deepEqual(hubCalls(page), [["syncPrStatus", { runId: FULL.runId }]]);
	await press(page, "Approve & continue");
	await becomes(() => hubCalls(page).length, 2);
	const [, decided, ...more] = hubCalls(page);
	assert.deepEqual(more, []);
	const { operationId, ...sent } = decided?.[1] as { readonly operationId: string };
	assert.match(operationId, /./);
	assert.deepEqual(
		[decided?.[0], sent],
		[
			"decideGate",
			{
				...{ runId: FULL.runId, stage: FULL.currentStage, gateRevision: 3 },
				...{ action: "approve", note: "" },
			},
		],
	);
});

test("T243 a board card has its run's state and pull request as before, with the same marks and words", async () => {
	await opened(hubOf(FULL));
	await becomes(() => has('[data-hub-task="one"] [data-hub-pr]'), true);
	const line = document.querySelector('[data-hub-task="one"] [data-hub-pr]')?.parentElement;
	assert.deepEqual(
		[...(line?.children ?? [])].map((part) => [
			part.tagName,
			part.getAttributeNames().filter((name) => name.startsWith("data-hub")),
		]),
		[
			["SPAN", ["data-hub-execution-state"]],
			["SPAN", ["data-hub-pr"]],
		],
	);
	const chips = [...(line?.querySelectorAll('[data-hub-pr="synced"] > [data-hub-pr-fact]') ?? [])];
	assert.deepEqual(
		chips.map((chip) => chip.textContent),
		["PR Open", "CI Failing", "Merge conflict"],
	);
	assert.equal(has('[data-hub-task="one"] [data-hub-run-facts]'), false);
});
