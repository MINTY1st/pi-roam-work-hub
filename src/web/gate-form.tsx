// The owner's gate at a run's stage: approve it, or send it back with what has to change.

import { Button, Checkbox, Form, Heading, Notice, SelectionControlAndLabel, Stack } from "@earendil-works/elanor-react";
import { ErrorLine, useAction } from "@earendil-works/pi-roam/v1/web";
import { useId, useState } from "react";
import { type DevflowRun, type GateAction, LIMITS } from "../own.ts";
import { TextField, useHub, useTexts } from "./hub-kit.tsx";
import styles from "./work-hub.module.css";

/** Keyed by the run's stage, so nothing written or ticked for one gate is left for the next. */
export function Gate({ run }: { readonly run: DevflowRun }) {
	const text = useTexts();
	const { hub } = useHub();
	const action = useAction();
	const headingId = useId();
	const [note, setNote] = useState("");
	const [override, setOverride] = useState(false);
	const [noteMissing, setNoteMissing] = useState(false);
	const { runId, currentStage: stage, mustFixCount } = run;
	const hasFindings = mustFixCount > 0;
	const decide = (decision: GateAction) => {
		const isMissing = decision === "request_changes" && note.trim() === "";
		setNoteMissing(isMissing);
		if (isMissing) return;
		const overrideMustFix = decision === "approve" && hasFindings && override;
		void action.run((context) =>
			hub.decideGate({ runId, stage, action: decision, note: note.trim(), overrideMustFix }, context),
		);
	};
	return (
		<Form aria-labelledby={headingId} className={styles.gate} onFormSubmit={() => decide("approve")}>
			<Heading id={headingId} level={3} size={5}>
				{text("gateOf", stage)}
			</Heading>
			{hasFindings ? <FindingsLeft count={mustFixCount} onOverride={setOverride} override={override} /> : null}
			<TextField
				hint={text("noteHint")}
				label={text("note")}
				max={LIMITS.text}
				onChange={setNote}
				problem={noteMissing && note.trim() === "" ? text("noteMissing") : undefined}
				rows={2}
				value={note}
			/>
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
			<Stack direction="row" gap="small" wrap="wrap">
				<Button disabled={hasFindings && !override} pending={action.pending} type="submit">
					{text("approve")}
				</Button>
				<Button disabled={action.pending} hierarchy="secondary" onClick={() => decide("request_changes")}>
					{text("requestChanges")}
				</Button>
			</Stack>
		</Form>
	);
}

type FindingsLeftProps = {
	readonly count: number;
	readonly override: boolean;
	readonly onOverride: (override: boolean) => void;
};

function FindingsLeft({ count, override, onOverride }: FindingsLeftProps) {
	const text = useTexts();
	return (
		<Stack align="stretch" gap="small">
			<Notice.Root live={false} semantic="warning">
				<Notice.Icon />
				<Notice.Title>{text("mustFixLeft", count)}</Notice.Title>
			</Notice.Root>
			<SelectionControlAndLabel
				control={
					<Checkbox.Root checked={override} onCheckedChange={onOverride}>
						<Checkbox.Indicator />
					</Checkbox.Root>
				}
			>
				{text("override")}
			</SelectionControlAndLabel>
		</Stack>
	);
}
