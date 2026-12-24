// A gate in Pi Roam's own inbox, on stand-ins: decided in its form, and closed by the page once the hub has decided it.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { invalid } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { gateInputOf } from "../src/domain/inbox-logic.ts";
import { type DevflowRun, type GateApprovalAnswer, type InboxCloseReason, WorkHubRemote } from "../src/own.ts";
import { hubPath } from "../src/web/hub-kit.tsx";
import {
	GateApprovalDescription,
	GateApprovalForm,
	type GateApprovalFormProps,
} from "../src/web/inbox-request-form.tsx";
import {
	aHub,
	aProject,
	aRun,
	closed,
	closingInbox,
	has,
	hub,
	hubCalls,
	opened,
	RUN,
	requestAnswers,
	shows,
} from "./web-kit.tsx";

afterEach(closed);

const SOON = { timeout: 5000 };
type Page = Awaited<ReturnType<typeof opened>>;
const REQUEST = "request-1" as GateApprovalFormProps["request"];
const FORM = "[data-hub-gate-request]";

const project = aProject();
const stages = aRun().stages.map((stage) =>
	stage.stage === "design" ? { ...stage, status: "active" as const, summary: "Two shards" } : stage,
);
const atGate = (more: Partial<DevflowRun> = {}) =>
	aRun({
		managed: true,
		attempt: 1,
		executionState: "awaiting_approval",
		gateStatus: "awaiting_approval",
		currentStage: "design",
		gateRevision: 3,
		approvedGoal: "The index is live",
		stages,
		...more,
	});
const hubWith = (...devflows: DevflowRun[]) => aHub({ projects: [project], devflows });
const approvedRun = (run: DevflowRun) => ({
	...run,
	executionState: "queued" as const,
	gateStatus: "approved" as const,
});

/** What the inbox gives the form of `run`'s gate, as it was raised; `sent` gets each answer. */
function propsOf(run: DevflowRun, more: Partial<GateApprovalFormProps> = {}): GateApprovalFormProps {
	return {
		request: REQUEST,
		workspace: ids.workspace("home"),
		place: "Home",
		openSheet: () => {},
		input: gateInputOf(run, project),
		why: "",
		asker: "Plugin",
		mine: undefined,
		progress: { answered: 0, declined: 0, of: 1 },
		compact: false,
		status: "open",
		canAnswer: true,
		pending: false,
		failed: false,
		refreshing: false,
		draft: undefined,
		setDraft: () => {},
		answer: async () => {},
		decline: async () => {},
		...more,
	};
}

type Case = {
	readonly live?: readonly DevflowRun[];
	readonly props?: Partial<GateApprovalFormProps>;
	readonly language?: string;
	readonly answers?: NonNullable<Parameters<typeof opened>[1]>["answers"];
};

async function formOf(run: DevflowRun, { live = [run], props, language = "en", answers }: Case = {}) {
	const node = <GateApprovalForm {...propsOf(run, props)} />;
	const page = await opened(hubWith(...live), { address: "/", language, node, ...(answers && { answers }) });
	await waitFor(() => assert.equal(has(FORM), true), SOON);
	return page;
}

const form = () => within(document.querySelector<HTMLElement>(FORM) ?? document.body);
const button = (name: string) => form().findByRole<HTMLButtonElement>("button", { name }, SOON);
const press = async (name: string) => fireEvent.click(await button(name));
const note = async (value: string) => fireEvent.change(await form().findByLabelText(/^Note/), { target: { value } });
const hubOperation = (page: Page) => (hubCalls(page)[0]?.[1] as { readonly operationId?: string }).operationId;

it("T150 the form shows the gate's project, run, goal and stage, and leads to it in the hub", async () => {
	await formOf(atGate());
	for (const said of ["Search revamp", "Index rebuild", "The index is live", "Two shards", "Rev 3"])
		await waitFor(() => assert.equal(shows(said), true, said), SOON);
	const link = form().getByRole("link", { name: "Open in Work Hub" });
	assert.equal(link.getAttribute("href"), hubPath({ view: "devflow", runId: RUN }));
});

it("T150 an approval reaches the hub first, then the request, as one operation", async () => {
	const order: string[] = [];
	const sent: GateApprovalAnswer[] = [];
	const answers = () => {
		order.push("hub");
		return null;
	};
	const answer = async (value: GateApprovalAnswer) => {
		order.push("request");
		sent.push(value);
	};
	const page = await formOf(atGate(), { answers, props: { answer } });
	await note(" Go on ");
	await press("Approve & continue");
	await waitFor(() => assert.deepEqual(order, ["hub", "request"]), SOON);
	const operationId = hubOperation(page);
	assert.match(operationId ?? "", /^[A-Za-z0-9][A-Za-z0-9._-]{7,127}$/);
	const decision = { action: "approve", note: "Go on", operationId };
	assert.deepEqual(hubCalls(page), [["decideGate", { runId: RUN, stage: "design", gateRevision: 3, ...decision }]]);
	assert.deepEqual(sent, [{ kind: "decision", ...decision }]);
});

it("T150 changes are requested with a reason, and a refusal of the hub answers no request", async () => {
	const sent: GateApprovalAnswer[] = [];
	const answers = () => {
		throw new Error("refused");
	};
	const answer = async (value: GateApprovalAnswer) => void sent.push(value);
	const page = await formOf(atGate(), { answers, props: { answer } });
	await press("Request changes");
	await waitFor(() => assert.equal(shows("Write what has to change."), true), SOON);
	assert.deepEqual(hubCalls(page), []);
	await note("Split it");
	await press("Request changes");
	await waitFor(() => assert.equal(hubCalls(page).length, 1), SOON);
	await waitFor(() => assert.equal(has('[role="alert"]'), true), SOON);
	assert.deepEqual(sent, []);
	assert.equal((await button("Approve & continue")).disabled, false);
});

it("T150 must-fix findings block a managed run's approval, and only a manual one's can be overridden", async () => {
	await formOf(atGate({ mustFixCount: 2 }));
	assert.equal((await button("Approve & continue")).disabled, true);
	assert.equal(shows("2 must-fix findings block approval on managed runs."), true);
	assert.equal(has('[role="checkbox"]'), false);
	await closed();
	await formOf(atGate({ mustFixCount: 2, managed: false, executionState: "manual" }));
	assert.equal((await button("Approve & continue")).disabled, true);
	assert.equal(has('[role="checkbox"]'), true);
});

it("T150 a gate that the hub has handled meanwhile says so and takes no decision", async () => {
	const run = atGate();
	await formOf(run);
	await button("Approve & continue");
	hub.set(hubWith(approvedRun(run)));
	await waitFor(() => assert.equal(shows("Work Hub has already handled this gate."), true), SOON);
	assert.equal(form().queryByRole("button", { name: "Approve & continue" }), null);
	assert.ok(form().getByRole("link", { name: "Open in Work Hub" }));
});

it("T150 a decision on its way isn't taken for one that was made elsewhere", async () => {
	const run = atGate();
	const reached = Promise.withResolvers<void>();
	const answers = () => {
		hub.set(hubWith(approvedRun(run)));
		return null;
	};
	await formOf(run, { answers, props: { answer: () => reached.promise } });
	await press("Approve & continue");
	await waitFor(() => assert.equal(shows("Two shards"), true), SOON);
	assert.equal(shows("Work Hub has already handled this gate."), false);
	reached.resolve();
	await waitFor(() => assert.equal(shows("Work Hub has already handled this gate."), true), SOON);
});

it("T150 no decision can be sent while the inbox can't take an answer", async () => {
	await formOf(atGate(), { props: { canAnswer: false, refreshing: true } });
	assert.equal((await button("Approve & continue")).disabled, true);
	assert.equal((await button("Request changes")).disabled, true);
});

it("T150 the history says how a gate was decided, or why the hub closed it", async () => {
	const past = async (mine: GateApprovalAnswer | null, status: GateApprovalFormProps["status"] = "resolved") => {
		await formOf(atGate(), { live: [], props: { mine, status, canAnswer: false } });
		const words = document.querySelector(FORM)?.textContent ?? "";
		assert.equal(form().queryByRole("button"), null);
		await closed();
		return words;
	};
	const reasons: Record<InboxCloseReason, RegExp> = {
		decided: /Closed by Work Hub: decided there/,
		stopped: /Closed by Work Hub: the run was stopped/,
		completed: /Closed by Work Hub: the run is complete/,
		superseded: /Closed by Work Hub: a newer gate replaced it/,
		gone: /Closed by Work Hub: the run is no longer there/,
	};
	for (const [reason, words] of Object.entries(reasons))
		assert.match(await past({ kind: "synced", reason: reason as InboxCloseReason }), words);
	assert.match(await past({ kind: "decision", action: "approve", note: "Go on" }), /Approved Design.*Go on/);
	assert.match(await past(null, "declined"), /Requested changes on Design/);
});

it("T150 the form and its line in the inbox speak Japanese", async () => {
	await formOf(atGate(), { live: [], language: "ja" });
	await waitFor(() => assert.equal(shows("このゲートは Work Hub 側で既に処理されました。"), true), SOON);
	assert.ok(form().getByRole("link", { name: "Work Hub で開く" }));
	await closed();
	const line = <GateApprovalDescription input={gateInputOf(atGate(), project)} />;
	await opened(aHub(), { address: "/", language: "ja", node: line });
	assert.equal(shows("Search revamp · Index rebuild"), true);
});

const OTHER = "request-2" as GateApprovalFormProps["request"];
const synced = (request: string, reason: InboxCloseReason) => [request, { answer: { kind: "synced", reason } }];
/** Long enough for anything the page would still send. */
const settling = () => new Promise((resolve) => setTimeout(resolve, 100));

it("T151 the page closes each request whose gate is over once, however often the hub says so", async () => {
	const page = await opened(aHub(), { address: "/" });
	closingInbox.set([{ requestId: REQUEST, reason: "stopped" }]);
	await waitFor(() => assert.deepEqual(requestAnswers(page), [synced(REQUEST, "stopped")]), SOON);
	closingInbox.set([
		{ requestId: REQUEST, reason: "stopped" },
		{ requestId: OTHER, reason: "decided" },
	]);
	hub.set(aHub({ projects: [project] }));
	await waitFor(() => assert.equal(requestAnswers(page).length, 2), SOON);
	await settling();
	assert.deepEqual(requestAnswers(page), [synced(REQUEST, "stopped"), synced(OTHER, "decided")]);
});

it("T151 a request that is settled already, or a page that closes meanwhile, reports nothing", async () => {
	const late = Promise.withResolvers<null>();
	const answers = ({ params }: { readonly params: unknown }) => {
		if (JSON.stringify(params).includes(OTHER)) return late.promise;
		throw invalid("args", "This request is already settled.");
	};
	const page = await opened(aHub(), { address: "/", answers });
	closingInbox.set([
		{ requestId: REQUEST, reason: "decided" },
		{ requestId: OTHER, reason: "gone" },
	]);
	await waitFor(() => assert.equal(requestAnswers(page).length, 2), SOON);
	await settling();
	assert.equal(requestAnswers(page).length, 2);
	assert.equal(has('[role="alert"]'), false);
	// The page goes first, with the other answer still on its way: `closed` finds any error it reports.
	const closing = closed();
	setTimeout(() => late.resolve(null), 50);
	await closing;
});

it("T151 a decision in the form is the request's answer: the page closes it only after", async () => {
	const run = atGate();
	const reached = Promise.withResolvers<void>();
	const answers = ({ contract }: { readonly contract: string }) => {
		if (contract !== WorkHubRemote.name) return null;
		closingInbox.set([{ requestId: REQUEST, reason: "decided" }]);
		return null;
	};
	const page = await formOf(run, { answers, props: { answer: () => reached.promise } });
	await press("Approve & continue");
	await waitFor(() => assert.equal(hubCalls(page).length, 1), SOON);
	await settling();
	assert.deepEqual(requestAnswers(page), []);
	reached.resolve();
	await waitFor(() => assert.deepEqual(requestAnswers(page), [synced(REQUEST, "decided")]), SOON);
});

it("T151 a page of someone who owns nothing closes no request", async () => {
	const page = await opened(aHub(), { address: "/", owner: false });
	closingInbox.set([{ requestId: REQUEST, reason: "stopped" }]);
	await settling();
	assert.deepEqual(requestAnswers(page), []);
});
