// A managed run on stand-ins: started from its task's drawer, decided and stopped there and in the approval inbox, and
// what its pull request's checks say.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import type { DevflowRun, PrSyncSnapshot } from "../src/own.ts";
import type { WorkHubRoute } from "../src/web/work-hub-route.ts";
import { aHub, aProject, aRun, aTask, closed, has, hub, hubCalls, opened, RUN, task } from "./web-kit.tsx";

afterEach(closed);

const SOON = { timeout: 5000 };
type Page = Awaited<ReturnType<typeof opened>>;
const one = (selector: string) => document.querySelector<HTMLElement>(selector);
const textOf = (selector: string) => one(selector)?.textContent ?? "";
const TASK_DRAWER = '[data-hub-drawer="task"]';
const PANEL = `${TASK_DRAWER} [data-hub-execution]`;
const INBOX: WorkHubRoute = { view: "devflow", runId: null };
const RUN_CARD = `[data-hub-run="${RUN}"]`;

const managed = (more: Partial<DevflowRun> = {}): DevflowRun =>
	aRun({
		taskId: task("one"),
		managed: true,
		attempt: 1,
		executionState: "running",
		approvedGoal: "The index is live",
		...more,
	});
const atGate = (more: Partial<DevflowRun> = {}) =>
	managed({ gateStatus: "awaiting_approval", executionState: "awaiting_approval", gateRevision: 3, ...more });
const hubWith = (...devflows: DevflowRun[]) => aHub({ projects: [aProject()], tasks: [aTask("one")], devflows });

async function openTask(page: Page) {
	fireEvent.click(await page.screen.findByRole("button", { name: "Task one" }));
	await waitFor(() => assert.equal(has(PANEL), true), SOON);
	return within(one(TASK_DRAWER) ?? document.body);
}

const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const called = (page: Page, count: number) => waitFor(() => assert.equal(hubCalls(page).length, count), SOON);
/** The input of the page's call `index` without its operation's ID, which must be one the server takes. */
function sentAt(page: Page, index: number) {
	const [method, input] = hubCalls(page)[index] ?? [];
	const { operationId, ...sent } = input as { readonly operationId?: string };
	assert.match(operationId ?? "", /^[A-Za-z0-9][A-Za-z0-9._-]{7,127}$/);
	return { method, sent, operationId };
}

it("T132 a backlog task starts a pipeline only once its goal is confirmed in its drawer", async () => {
	const page = await opened(hubWith());
	const drawer = await openTask(page);
	fireEvent.click(drawer.getByRole("button", { name: "Start pipeline (Mark Ready)" }));
	const form = within(await drawer.findByRole("form", { name: "Confirm target & goal" }));
	assert.match(textOf(PANEL), /Moving a card never starts execution/);
	const confirm = form.getByRole<HTMLButtonElement>("button", { name: "Confirm & mark Ready" });
	assert.equal(confirm.disabled, true);
	const repository = form.getByLabelText(/^Repository key/);
	type(form.getByLabelText(/^Target & goal/), " The index is live ");
	type(repository, "not a key");
	await waitFor(() => assert.equal(confirm.disabled, true), SOON);
	type(repository, "search/index");
	await waitFor(() => assert.equal(confirm.disabled, false), SOON);
	assert.deepEqual(hubCalls(page), []);
	fireEvent.click(confirm);
	await called(page, 1);
	const { method, sent } = sentAt(page, 0);
	assert.equal(method, "startManagedRun");
	const goal = { goal: "The index is live", preset: "standard", repoKey: "search/index", baseBranch: null };
	assert.deepEqual(sent, { taskId: task("one"), ...goal });
	await waitFor(() => assert.equal(has(`${PANEL} form`), false), SOON);
});

it("T132 a start that is refused is tried again as the same operation", async () => {
	const answers = () => {
		throw new Error("out of reach");
	};
	const page = await opened(hubWith(), { answers });
	const drawer = await openTask(page);
	fireEvent.click(drawer.getByRole("button", { name: "Start pipeline (Mark Ready)" }));
	type(await drawer.findByLabelText(/^Target & goal/), "Live");
	const confirm = drawer.getByRole<HTMLButtonElement>("button", { name: "Confirm & mark Ready" });
	for (const count of [1, 2]) {
		await waitFor(() => assert.equal(confirm.disabled, false), SOON);
		fireEvent.click(confirm);
		await called(page, count);
		await waitFor(() => assert.notEqual(confirm.getAttribute("aria-busy"), "true"), SOON);
	}
	assert.equal(sentAt(page, 0).operationId, sentAt(page, 1).operationId);
	assert.equal(has(`${PANEL} form`), true);
});

it("T132 moving a card, by its buttons or its drawer, never starts one", async () => {
	const page = await opened(hubWith());
	fireEvent.click(await page.screen.findByRole("button", { name: "Move Task one to In progress" }));
	await called(page, 1);
	const drawer = await openTask(page);
	await page.user.click(drawer.getByRole("combobox", { name: "Column" }));
	await page.user.click(await page.screen.findByRole("option", { name: "In progress" }));
	await called(page, 2);
	assert.deepEqual(
		hubCalls(page).map(([method]) => method),
		["updateTask", "updateTask"],
	);
	hub.set(aHub({ projects: [aProject()], tasks: [aTask("one", { column: "in_progress" })] }));
	await waitFor(() => assert.equal(has(PANEL), false), SOON);
});

for (const [language, words] of [
	["en", { state: "Waiting for provider", none: /No execution provider/, many: /Multiple execution providers/ }],
	["ja", { state: "プロバイダー待機", none: /実行プロバイダーが未接続/, many: /複数の実行プロバイダー/ }],
] as const) {
	it(`T133 a run that waits for a provider says so, on its card, in its drawer and in the inbox (${language})`, async () => {
		const waiting = managed({ executionState: "awaiting_provider" });
		const page = await opened(hubWith(waiting), { language });
		await openTask(page);
		assert.ok(textOf('[data-hub-task="one"]').includes(words.state));
		for (const said of [words.none, /The index is live/]) assert.match(textOf(PANEL), said);
		assert.ok(textOf(PANEL).includes(words.state));
		const conflict = { state: "conflict", providerId: null, displayName: null, providerCount: 2 } as const;
		hub.set({ ...hubWith(waiting), providerStatus: conflict });
		await waitFor(() => assert.match(textOf(PANEL), words.many), SOON);
		await closed();
		await opened(hubWith(waiting), { language, route: INBOX });
		await waitFor(() => assert.match(textOf(RUN_CARD), words.none), SOON);
		assert.ok(textOf(RUN_CARD).includes(words.state));
	});
}

for (const place of ["drawer", "inbox"] as const) {
	const shown = async (run: DevflowRun) => {
		const page = await opened(hubWith(run), place === "inbox" ? { route: INBOX } : {});
		if (place === "drawer") return { page, view: await openTask(page) };
		await waitFor(() => assert.equal(has(RUN_CARD), true), SOON);
		return { page, view: within(one(RUN_CARD) ?? document.body) };
	};

	it(`T133 the ${place} decides a managed run's gate as the owner saw it`, async () => {
		const { page, view } = await shown(atGate());
		fireEvent.click(view.getByRole("button", { name: "Approve & continue" }));
		await called(page, 1);
		const gate = { runId: RUN, stage: "design", gateRevision: 3 };
		const approval = sentAt(page, 0);
		assert.deepEqual([approval.method, approval.sent], ["decideGate", { ...gate, note: "", action: "approve" }]);
		type(view.getByLabelText(/^Note/), "Shorter");
		await waitFor(
			() => assert.equal(view.getByRole<HTMLButtonElement>("button", { name: "Request changes" }).disabled, false),
			SOON,
		);
		fireEvent.click(view.getByRole("button", { name: "Request changes" }));
		await called(page, 2);
		const refusal = sentAt(page, 1);
		assert.deepEqual(refusal.sent, { ...gate, note: "Shorter", action: "request_changes" });
		assert.notEqual(refusal.operationId, approval.operationId);
	});

	it(`T133 the ${place} approves no managed run with must-fix findings, and offers no way around`, async () => {
		const { view } = await shown(atGate({ mustFixCount: 2 }));
		assert.equal(view.getByRole<HTMLButtonElement>("button", { name: "Approve & continue" }).disabled, true);
		assert.equal(view.queryAllByRole("checkbox").length, 0);
		assert.ok(view.getByText("2 must-fix findings block approval on managed runs."));
		assert.equal(view.getByRole<HTMLButtonElement>("button", { name: "Request changes" }).disabled, false);
	});

	it(`T133 the ${place} stops a managed run after a question, and only one that is under way`, async () => {
		const { page, view } = await shown(managed());
		fireEvent.click(view.getByRole("button", { name: "Stop" }));
		await page.screen.findByText(/Already pushed commits are not undone/);
		assert.deepEqual(hubCalls(page), []);
		const dialog = within(page.screen.getByRole("dialog", { name: "Stop Index rebuild" }));
		fireEvent.click(dialog.getByRole("button", { name: "Stop" }));
		await called(page, 1);
		const { method, sent } = sentAt(page, 0);
		assert.deepEqual([method, sent], ["stopManagedRun", { runId: RUN }]);
		for (const executionState of ["stopping", "stopped"] as const) {
			hub.set(hubWith(managed({ executionState })));
			await waitFor(() => assert.equal(view.queryAllByRole("button", { name: "Stop" }).length, 0), SOON);
		}
	});
}

it("T133 a task whose run failed says why, and can start another", async () => {
	const page = await opened(hubWith(managed({ executionState: "failed", lastError: "No room left" })));
	const drawer = await openTask(page);
	assert.match(textOf(PANEL), /Failed[\s\S]*No room left/);
	assert.ok(drawer.getByRole("button", { name: "Start pipeline (Mark Ready)" }));
});

const CHECKED = { checkedAtMs: Date.UTC(2026, 11, 2), checksPassed: 3, checksPending: 0 } as const;
const BROKEN: PrSyncSnapshot = {
	...CHECKED,
	...{ status: "synced", prState: "open", isDraft: false, ciStatus: "failing" },
	...{ checksFailed: 1, checksTotal: 4, mergeConflict: "conflicting" },
};
const silent = (status: PrSyncSnapshot["status"]): PrSyncSnapshot => ({
	...CHECKED,
	...{ status, ciStatus: "unknown", checksPassed: 0, checksFailed: 0, checksTotal: 0, mergeConflict: "unknown" },
});
const PR_WORDS = {
	en: {
		broken: ["PR Open", "CI Failing", "Merge conflict"],
		draft: ["PR Draft", "CI Running"],
		silent: { unavailable: "gh CLI unavailable", unauthenticated: "gh CLI not signed in", error: "PR sync failed" },
		sync: "Sync PR / CI",
	},
	ja: {
		broken: ["PR オープン", "CI 失敗", "コンフリクトあり"],
		draft: ["PR 下書き", "CI 実行中"],
		silent: { unavailable: "gh 未導入", unauthenticated: "gh 未認証", error: "PR 同期エラー" },
		sync: "PR / CI を同期",
	},
} as const;

for (const language of ["en", "ja"] as const) {
	const words = PR_WORDS[language];
	const prUrl = "https://github.com/example/search/pull/7";
	const chips = (place: string) =>
		[...document.querySelectorAll(`${place} [data-hub-pr] [data-hub-pr-fact]`)].map((chip) => chip.textContent);

	it(`T134 cards, drawer and inbox show what gh said of the pull request, and ask again (${language})`, async () => {
		const page = await opened(hubWith(managed({ prUrl, prSync: BROKEN })), { language });
		await openTask(page);
		assert.deepEqual(chips('[data-hub-task="one"]'), words.broken);
		assert.deepEqual(chips(PANEL), words.broken);
		const draft = { ...BROKEN, isDraft: true, ciStatus: "pending", mergeConflict: "clean" } as const;
		hub.set(hubWith(managed({ prUrl, prSync: draft })));
		await waitFor(() => assert.deepEqual(chips(PANEL), words.draft), SOON);
		for (const status of ["unavailable", "unauthenticated", "error"] as const) {
			hub.set(hubWith(managed({ prUrl, prSync: silent(status) })));
			await waitFor(() => assert.deepEqual(chips(PANEL), [words.silent[status]]), SOON);
		}
		fireEvent.click(within(one(PANEL) ?? document.body).getByRole("button", { name: words.sync }));
		await waitFor(() => assert.deepEqual(hubCalls(page), [["syncPrStatus", { runId: RUN }]]), SOON);
		await closed();

		const inbox = await opened(hubWith(managed({ prUrl, prSync: BROKEN })), { language, route: INBOX });
		await waitFor(() => assert.deepEqual(chips(RUN_CARD), words.broken), SOON);
		fireEvent.click(inbox.screen.getByRole("button", { name: words.sync }));
		await waitFor(() => assert.deepEqual(hubCalls(inbox), [["syncPrStatus", { runId: RUN }]]), SOON);
	});
}

it("T134 a run without a pull request has nothing to sync", async () => {
	const page = await opened(hubWith(managed()));
	await openTask(page);
	assert.equal(has("[data-hub-pr]"), false);
});
