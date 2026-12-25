// The coding rail's group of the runs under way, between Pinned and the places. It only reads the hub that the page
// holds already, and draws nothing without one or without a run.

import { ButtonLink, SideNavigation } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { CodeIcon, OpenInNewIcon, useLinkHref, useLinks } from "@earendil-works/pi-roam/v1/web";
import { useId } from "react";
import { type RailRun, railRunsOf } from "../domain/rail-logic.ts";
import { RunStateChip, urgentTone } from "./execution-controls.tsx";
import { hubPath, useOwnedHub, useTexts } from "./hub-kit.tsx";
import styles from "./run-facts.module.css";
import { CopyValue, prAddressOf, RunFactsLine } from "./run-facts.tsx";

export function RailRuns() {
	const text = useTexts();
	const linkHref = useLinkHref();
	const { hold } = useOwnedHub();
	const label = useId();
	if (hold.kind !== "ready") return null;
	const { rows, more } = railRunsOf(hold.held.data.snapshot);
	if (rows.length === 0) return null;
	return (
		<SideNavigation.Root aria-labelledby={label} data-hub-rail-runs="">
			<SideNavigation.Group aria-labelledby={label} role="group">
				<SideNavigation.GroupLabel className={styles.railLabel} id={label}>
					{text("railRuns")}
				</SideNavigation.GroupLabel>
				<SideNavigation.List>
					{rows.map((row) => (
						<RailRunItem key={row.run.runId} row={row} />
					))}
					{more === 0 ? null : (
						<SideNavigation.Item>
							<a
								className={styles.railMore}
								data-hub-rail-more=""
								href={linkHref(hubPath({ view: "devflow", runId: null }))}
							>
								{text("railMore", more)}
							</a>
						</SideNavigation.Item>
					)}
				</SideNavigation.List>
			</SideNavigation.Group>
		</SideNavigation.Root>
	);
}

function RailRunItem({ row }: { readonly row: RailRun }) {
	const text = useTexts();
	const linkHref = useLinkHref();
	const { run } = row;
	const { runId, title, managed, executionState, gateStatus } = run;
	const state = managed ? text("executionState", executionState) : text("gateStatus", gateStatus);
	return (
		<SideNavigation.Item className={styles.railRun} data-hub-rail-run={runId} data-tone={urgentTone(run)}>
			<a
				aria-label={text("railRunLabel", title, state)}
				className={styles.railLink}
				href={linkHref(hubPath({ view: "devflow", runId }))}
			>
				<span className={styles.railTitle}>{title}</span>
				<RunStateChip density="compact" run={run} />
			</a>
			<RailFacts row={row} />
		</SideNavigation.Item>
	);
}

/** The line below: what is known of the branch, the pull request and the session, or nothing. */
function RailFacts({ row: { run, sessionId } }: { readonly row: RailRun }) {
	const text = useTexts();
	const { branch, prSync } = run;
	const prUrl = prAddressOf(run);
	const isKnown = branch !== "" || [prSync, prUrl, sessionId].some((fact) => fact !== null);
	if (!isKnown) return null;
	return (
		<div className={styles.railFacts} data-hub-rail-facts="">
			<BranchName branch={branch} />
			{prSync === null ? null : <RunFactsLine prSync={prSync} />}
			{branch === "" ? null : <CopyValue label={text("copyBranch")} value={branch} />}
			{prUrl === null ? null : (
				<ButtonLink
					aria-label={text("openPr")}
					density="compact"
					hierarchy="tertiary"
					href={prUrl}
					iconStart={<OpenInNewIcon />}
					rel="noopener noreferrer"
					target="_blank"
				/>
			)}
			{sessionId === null ? null : <SessionIcon sessionId={sessionId} />}
		</div>
	);
}

function BranchName({ branch }: { readonly branch: string }) {
	if (branch === "") return null;
	return (
		<code className={styles.railBranch} title={branch}>
			{branch}
		</code>
	);
}

function SessionIcon({ sessionId }: { readonly sessionId: string }) {
	const text = useTexts();
	const links = useLinks();
	return (
		<ButtonLink
			aria-label={text("openSession")}
			density="compact"
			hierarchy="tertiary"
			href={links.href({ kind: "workspace", workspace: sessionId as WorkspaceId }, { kind: "app", app: CodingApp })}
			iconStart={<CodeIcon />}
		/>
	);
}
