// The owner's gate at a run's stage: approve it, or send it back with what has to change.

import { Button, Checkbox, Form, Heading, Notice, SelectionControlAndLabel, Stack } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useAction } from "@earendil-works/pi-roam/v1/web";
import { useId, useState } from "react";
import { type DevflowRun, type GateAction, type GateDecisionDraft, LIMITS } from "../own.ts";
import { newOperationId, TextField, useHub, useTexts } from "./hub-kit.tsx";
import styles from "./work-hub.module.css";

const newOperations = () => ({ approve: newOperationId(), request_changes: newOperationId() });

/** The decision of the gate as the page shows it. Only a manual run's approval overrides findings. */
function draftOf(run: DevflowRun, { overrideMustFix, ...decision }: Omit<GateDecisionDraft, "runId" | "stage">) {
	const { runId, currentStage: stage, managed, gateRevision, mustFixCount } = run;
	const terms = managed
		? { gateRevision }
		: { overrideMustFix: decision.action === "approve" && mustFixCount > 0 && overrideMustFix === true };
	return { runId, stage, ...decision, ...terms };
}

type GateProps = {
	readonly run: DevflowRun;
	/** Whether the place can't take a decision now. */
	readonly disabled?: boolean;
	/** Sends the decision, where the place has more to do with it than to tell the hub. */
	readonly decideWith?: (draft: GateDecisionDraft, context: Context) => Promise<unknown>;
};

/**
 * Keyed by the run's stage and gate, so nothing written or ticked for one gate is left for the next. A managed run takes
 * no override, and only a decision on the very gate the owner saw.
 */
export function Gate({ run, disabled = false, decideWith }: GateProps) {
	const text = useTexts();
	const { hub } = useHub();
	const action = useAction();
	const headingId = useId();
	const [note, setNote] = useState("");
	const [override, setOverride] = useState(false);
	const [wasAsked, setWasAsked] = useState(false);
	const [operations] = useState(newOperations);
	const { mustFixCount, managed } = run;
	const hasFindings = mustFixCount > 0;
	const decide = (decision: GateAction) => {
		setWasAsked(decision === "request_changes");
		if (decision === "request_changes" && note.trim() === "") return;
		const terms = managed ? { operationId: operations[decision] } : { overrideMustFix: override };
		const draft = draftOf(run, { action: decision, note: note.trim(), ...terms });
		void action.run((context) => (decideWith ?? hub.decideGate)(draft, context));
	};
	return (
		<Form aria-labelledby={headingId} className={styles.gate} onFormSubmit={() => decide("approve")}>
			<GateHeading id={headingId} run={run} />
			{hasFindings ? (
				<FindingsLeft count={mustFixCount} onOverride={managed ? undefined : setOverride} override={override} />
			) : null}
			<TextField
				hint={text("noteHint")}
				label={text("note")}
				max={LIMITS.text}
				onChange={setNote}
				problem={wasAsked && note.trim() === "" ? text("noteMissing") : undefined}
				rows={2}
				value={note}
			/>
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
			<Stack className={styles.gateActions} direction="row" gap="small" wrap="wrap">
				<Button disabled={disabled || (hasFindings && !override)} pending={action.pending} type="submit">
					{text("approve")}
				</Button>
				<Button
					disabled={disabled || action.pending}
					hierarchy="secondary"
					onClick={() => decide("request_changes")}
				>
					{text("requestChanges")}
				</Button>
			</Stack>
		</Form>
	);
}

/** The stage to decide on, and for a managed run which look at it this is. */
function GateHeading({ id, run }: { readonly id: string; readonly run: DevflowRun }) {
	const text = useTexts();
	const { currentStage, managed, gateRevision } = run;
	return (
		<Heading id={id} level={3} size={5}>
			{text("gateOf", currentStage)}
			{managed ? <span className={styles.muted}> {text("gateRevisionLabel", gateRevision)}</span> : null}
		</Heading>
	);
}

type FindingsLeftProps = {
	readonly count: number;
	readonly override: boolean;
	/** Without it, nothing gets past the findings: a managed run. */
	readonly onOverride: ((override: boolean) => void) | undefined;
};

function FindingsLeft({ count, override, onOverride }: FindingsLeftProps) {
	const text = useTexts();
	return (
		<Stack align="stretch" gap="small">
			<Notice.Root live={false} semantic="warning">
				<Notice.Icon />
				<Notice.Title>
					{text(onOverride === undefined ? "managedMustFixBlocked" : "mustFixLeft", count)}
				</Notice.Title>
			</Notice.Root>
			{onOverride === undefined ? null : (
				<SelectionControlAndLabel
					control={
						<Checkbox.Root checked={override} onCheckedChange={onOverride}>
							<Checkbox.Indicator />
						</Checkbox.Root>
					}
				>
					{text("override")}
				</SelectionControlAndLabel>
			)}
		</Stack>
	);
}
