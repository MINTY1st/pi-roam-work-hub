// A pipeline run's stages in a row: how each stands, in an icon and in words. A press shows its record below.

import { CheckIcon, WarningIcon } from "@earendil-works/pi-roam/v1/web";
import type { DevflowStage, StageKey, StageStatus } from "../own.ts";
import { useTexts } from "./hub-kit.tsx";
import styles from "./work-hub.module.css";

type StepperProps = {
	readonly title: string;
	readonly current: StageKey;
	readonly selected: StageKey;
	readonly stages: readonly DevflowStage[];
	readonly onSelect: (stage: StageKey) => void;
};

export function Stepper({ title, current, selected, stages, onSelect }: StepperProps) {
	const text = useTexts();
	return (
		<ol aria-label={text("stagesOf", title)} className={styles.stepper}>
			{stages.map(({ stage, status, summary }) => (
				<li aria-current={stage === current ? "step" : undefined} key={stage}>
					<button
						aria-pressed={stage === selected}
						className={styles.stepButton}
						data-hub-stage-button={stage}
						data-status={status}
						onClick={() => onSelect(stage)}
						type="button"
					>
						<span className={styles.stepName}>
							<StepIcon status={status} />
							{text("stage", stage)}
							{summary === "" ? null : <span aria-hidden="true" className={styles.stepRecord} />}
						</span>
						<span className={styles.stepStatus}>{text("stageStatus", status)}</span>
					</button>
				</li>
			))}
		</ol>
	);
}

function StepIcon({ status }: { readonly status: StageStatus }) {
	if (status === "passed") return <CheckIcon />;
	if (status === "changes_requested") return <WarningIcon />;
	return <span aria-hidden="true" className={styles.stepDot} />;
}
