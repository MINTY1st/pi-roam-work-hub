// A run's gate in Pi Roam's own inbox: the form that decides it there, or that says why it is over, and what closes the
// request of a gate that was decided elsewhere.

import { Notice, Stack } from "@earendil-works/elanor-react";
import { type Context, Request } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type RequestFormProps, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import { isGateStillMatching } from "../domain/inbox-logic.ts";
import {
	type ClosingInboxRequest,
	type DevflowRun,
	type GateApprovalAnswer,
	type GateApprovalInput,
	type GateDecisionDraft,
	WorkHubRemote,
} from "../own.ts";
import { hubSkin, useAppearance } from "./appearance.tsx";
import { Gate } from "./gate-form.tsx";
import { HubContext, HubLink, useHub, useOwnedHub, useTexts } from "./hub-kit.tsx";
import { RunFacts } from "./run-facts.tsx";
import styles from "./work-hub.module.css";

export type GateApprovalFormProps = RequestFormProps<GateApprovalInput, GateApprovalAnswer>;

/**
 * The decisions on their way from this page's forms, by request. The hub calls a request over as soon as it has the
 * decision; the settler waits for these, so that the history keeps the decision itself. One per page, as the inbox is.
 */
const deciding = new Map<ClosingInboxRequest["requestId"], Promise<void>>();

/** The gate's line in the inbox. */
export function GateApprovalDescription({ input }: { readonly input: GateApprovalInput }) {
	const text = useTexts();
	const { projectTitle, runTitle, stage } = input;
	return [projectTitle, runTitle, text("stage", stage)].filter((words) => words !== "").join(" · ");
}

export function GateApprovalForm(props: GateApprovalFormProps) {
	const [mode] = useAppearance();
	const text = useTexts();
	const { input, status } = props;
	return (
		<div className={styles.gateRequest} data-hub-gate-request={status} data-hub-skin={hubSkin(mode)}>
			<div className={styles.line}>
				<strong>
					<GateApprovalDescription input={input} />
				</strong>
				<HubLink route={{ view: "devflow", runId: input.runId }}>{text("openInHub")}</HubLink>
			</div>
			<GateFacts input={input} />
			{status === "open" ? <OpenGate {...props} /> : <PastGate {...props} />}
		</div>
	);
}

function GateFacts({ input: { approvedGoal, stageSummary } }: Pick<GateApprovalFormProps, "input">) {
	const text = useTexts();
	return (
		<>
			{approvedGoal === null ? null : (
				<p className={styles.written}>
					<span className={styles.muted}>{text("goalField")}: </span>
					{approvedGoal}
				</p>
			)}
			{stageSummary === "" ? null : <p className={styles.written}>{stageSummary}</p>}
		</>
	);
}

/** The gate as the hub has it now, which may be further than the request. */
function OpenGate(props: GateApprovalFormProps) {
	const { hold } = useOwnedHub();
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind !== "ready") return null;
	return (
		<HubContext value={hold.held}>
			<LiveGate {...props} />
		</HubContext>
	);
}

function LiveGate({ request, input, canAnswer, answer }: GateApprovalFormProps) {
	const text = useTexts();
	const { hub, devflows } = useHub();
	// The hub shows the gate as decided before the inbox has its answer: until then the form stays as it was.
	const [asked, setAsked] = useState<DevflowRun>();
	const live = devflows.find(({ runId }) => runId === input.runId);
	const run = asked ?? (isGateStillMatching(live, input) ? live : undefined);
	if (run === undefined)
		return (
			<Notice.Root live={false} semantic="information">
				<Notice.Icon />
				<Notice.Title>{text("gateHandled")}</Notice.Title>
			</Notice.Root>
		);
	const decide = async (draft: GateDecisionDraft, context: Context) => {
		const { promise, resolve } = Promise.withResolvers<void>();
		deciding.set(request, promise);
		setAsked(run);
		try {
			await hub.decideGate(draft, context);
			await answer(answerOf(draft));
		} finally {
			setAsked(undefined);
			deciding.delete(request);
			resolve();
		}
	};
	return (
		<>
			<RunFacts run={run} />
			<Gate decideWith={decide} disabled={!canAnswer && asked === undefined} run={run} />
		</>
	);
}

/** The hub's decision as the request's answer: one operation, so that the server never decides it again. */
function answerOf({ action, note, operationId, overrideMustFix }: GateDecisionDraft): GateApprovalAnswer {
	return {
		kind: "decision",
		action,
		note,
		...(operationId === undefined ? {} : { operationId }),
		...(overrideMustFix === undefined ? {} : { overrideMustFix }),
	};
}

/** In the history: what was decided, or why the hub closed the request without a decision here. */
function PastGate({ input: { stage }, mine, status }: GateApprovalFormProps) {
	const text = useTexts();
	if (status === "declined") return <p>{text("decided", "request_changes", stage, false)}</p>;
	if (mine === undefined || mine === null) return null;
	if (mine.kind === "synced") return <p>{text("closedByHub", mine.reason)}</p>;
	return (
		<Stack align="stretch" gap="xSmall">
			<p>{text("decided", mine.action, stage, mine.overrideMustFix === true)}</p>
			{mine.note === "" ? null : <p className={styles.written}>{mine.note}</p>}
		</Stack>
	);
}

/** Closes the requests whose gate is over: only a person's page can answer a request, so an owner's does it unasked. */
export function InboxRequestSettler() {
	const hold = useHeld(WorkHubRemote, {}, ["closingInboxRequests"]);
	if (hold.kind !== "ready") return null;
	return hold.held.data.closingInboxRequests.map((request) => <Settling key={request.requestId} {...request} />);
}

/** Answers one request once. That it is settled already, or not this owner's to answer, is nobody's trouble. */
function Settling({ requestId, reason }: ClosingInboxRequest) {
	const hold = useHeld(Request, { request: requestId }, []);
	const respond = hold.kind === "ready" ? hold.held.can.respond : undefined;
	const { run } = useAction();
	const isSent = useRef(false);
	useEffect(() => {
		if (respond === undefined || isSent.current) return;
		isSent.current = true;
		void run(async (context) => {
			await deciding.get(requestId);
			await respond.answer({ answer: { kind: "synced", reason } }, context);
		});
	}, [respond, run, requestId, reason]);
	return null;
}
