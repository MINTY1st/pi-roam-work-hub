import { SideNavigation } from "@earendil-works/elanor-react";
import { useLinkHref } from "@earendil-works/pi-roam/v1/web";
import { useId } from "react";
import { type RailRun, railRunsOf } from "../domain/rail-logic.ts";
import { RunStateChip, urgentTone } from "./execution-controls.tsx";
import { hubPath, useOwnedHub, useTexts } from "./hub-kit.tsx";
import styles from "./run-facts.module.css";

/** A separate group, leaving the host's session rows and their menus intact. */
export function RailRuns() {
	const text = useTexts();
	const label = useId();
	const { hold } = useOwnedHub();
	if (hold.kind !== "ready") return null;
	const { rows } = railRunsOf(hold.held.data.snapshot);
	if (rows.length === 0) return null;
	return (
		<SideNavigation.Root aria-labelledby={label} data-hub-rail-runs="">
			<SideNavigation.Group aria-labelledby={label} role="group">
				<SideNavigation.GroupLabel id={label}>{text("railRuns")}</SideNavigation.GroupLabel>
				<SideNavigation.List>
					{rows.map((row) => (
						<RunRow key={row.run.runId} {...row} />
					))}
				</SideNavigation.List>
			</SideNavigation.Group>
		</SideNavigation.Root>
	);
}

function RunRow({ run }: RailRun) {
	const text = useTexts();
	const linkHref = useLinkHref();
	const { runId, title, managed, executionState, gateStatus } = run;
	const state = managed ? text("executionState", executionState) : text("gateStatus", gateStatus);
	return (
		<SideNavigation.Item className={styles.row} data-hub-rail-run={runId} data-tone={urgentTone(run)}>
			<div className={styles.line}>
				<a
					className={styles.title}
					aria-label={text("railRunLabel", title, state)}
					href={linkHref(hubPath({ view: "devflow", runId }))}
					title={title}
				>
					{title}
				</a>
				<RunStateChip run={run} density="compact" />
			</div>
		</SideNavigation.Item>
	);
}
