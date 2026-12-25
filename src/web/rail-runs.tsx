import { SideNavigation } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { CodeIcon, OpenInNewIcon, useLinkHref, useLinks } from "@earendil-works/pi-roam/v1/web";
import { useId } from "react";
import { type RailRun, railRunsOf } from "../domain/rail-logic.ts";
import { RunStateChip, urgentTone } from "./execution-controls.tsx";
import { hubPath, useOwnedHub, useTexts } from "./hub-kit.tsx";
import styles from "./run-facts.module.css";
import { CopyFact, RunFactsLine, safePrUrl } from "./run-facts.tsx";

/** A separate group, leaving the host's session rows and their menus intact. */
export function RailRuns() {
	const linkHref = useLinkHref();
	const text = useTexts();
	const label = useId();
	const { hold } = useOwnedHub();
	if (hold.kind !== "ready") return null;
	const { rows, more } = railRunsOf(hold.held.data.snapshot);
	if (rows.length === 0) return null;
	return (
		<SideNavigation.Root aria-labelledby={label} data-hub-rail-runs="">
			<SideNavigation.Group aria-labelledby={label} role="group">
				<SideNavigation.GroupLabel id={label}>{text("railRuns")}</SideNavigation.GroupLabel>
				<SideNavigation.List>
					{rows.map((row) => (
						<RunRow key={row.run.runId} {...row} />
					))}
					{more === 0 ? null : (
						<SideNavigation.Item>
							<a className={styles.more} href={linkHref(hubPath({ view: "devflow", runId: null }))}>
								{text("railMore", more)}
							</a>
						</SideNavigation.Item>
					)}
				</SideNavigation.List>
			</SideNavigation.Group>
		</SideNavigation.Root>
	);
}

function RunRow({ run, sessionId }: RailRun) {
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
			<RailDetails run={run} sessionId={sessionId} />
		</SideNavigation.Item>
	);
}

function RailDetails({ run, sessionId }: RailRun) {
	const text = useTexts();
	const links = useLinks();
	const { branch, prSync } = run;
	const pull = safePrUrl(run.prUrl);
	if (branch === "" && prSync === null && pull === null && sessionId === null) return null;
	return (
		<div className={`${styles.line} ${styles.details}`}>
			{branch === "" ? null : <code title={branch}>{branch}</code>}
			{prSync === null ? null : <RunFactsLine prSync={prSync} />}
			{branch === "" ? null : <CopyFact value={branch} label={text("copyBranch")} />}
			{pull === null ? null : (
				<a href={pull} aria-label={text("openPr")} title={text("openPr")} rel="noopener noreferrer" target="_blank">
					<OpenInNewIcon />
				</a>
			)}
			{sessionId === null ? null : (
				<a
					href={links.href(
						{ kind: "workspace", workspace: sessionId as WorkspaceId },
						{ kind: "app", app: CodingApp },
					)}
					aria-label={text("openSession")}
					title={text("openSession")}
				>
					<CodeIcon />
				</a>
			)}
		</div>
	);
}
