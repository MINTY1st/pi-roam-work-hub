// A pipeline run's stages in a row: what each came to, in an icon and in words.

import { CheckIcon, WarningIcon } from "@earendil-works/pi-roam/v1/web";
import type { DevflowStage, StageKey, StageStatus } from "../own.ts";
import { useTexts } from "./hub-kit.tsx";
import styles from "./work-hub.module.css";

type StepperProps = {
	readonly title: string;
	readonly current: StageKey;
	readonly stages: readonly DevflowStage[];
};

export function Stepper({ title, current, stages }: StepperProps) {
	const text = useTexts();
	return (
		<ol aria-label={text("stagesOf", title)} className={styles.stepper}>
			{stages.map(({ stage, status, summary }) => (
				<li aria-current={stage === current ? "step" : undefined} data-status={status} key={stage}>
					<span className={styles.stepName}>
						<StepIcon status={status} />
						{text("stage", stage)}
					</span>
					<span className={styles.stepStatus}>{text("stageStatus", status)}</span>
					{summary === "" ? null : (
						<span className={styles.stepSummary} data-hub-step-summary={stage}>
							{summary}
						</span>
					)}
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
