// What is known of a run's branch, its pull request and its checks: as chips on a card, as the strip that a decision at
// its gate rests on, and as the few words that the coding rail has room for. What isn't known isn't drawn.

import { Button, ButtonLink, Chip, CopyButton } from "@earendil-works/elanor-react";
import { ErrorLine, OpenInNewIcon, RefreshIcon, useAction, WarningIcon } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import { isHttpsUrl, isSessionId } from "../domain/domain.ts";
import { type PrLinks, prLinksOf } from "../domain/pr-sync.ts";
import type { DevflowRun, PrSyncSnapshot } from "../own.ts";
import { SessionLink, useHub, useTexts } from "./hub-kit.tsx";
import styles from "./run-facts.module.css";
import hubStyles from "./work-hub.module.css";

const CI_TONES = {
	passing: "positive",
	failing: "negative",
	pending: "warning",
	none: "neutral",
	unknown: "neutral",
} as const;

type Fact = { readonly label: string; readonly tone: "neutral" | "positive" | "warning" | "negative" };

/** What gh said of the pull request, of its checks where it said so, and whether it conflicts. */
function usePrFacts(prSync: PrSyncSnapshot): { readonly pr?: Fact; readonly ci?: Fact; readonly hasConflict: boolean } {
	const text = useTexts();
	const { status, prState, isDraft, ciStatus, mergeConflict } = prSync;
	if (status !== "synced")
		return { pr: { label: text("prSyncFallback", status), tone: "warning" }, hasConflict: false };
	const state = prState === "open" && isDraft ? "draft" : prState;
	return {
		...(state === undefined
			? {}
			: { pr: { label: text("prStateLabel", state), tone: state === "merged" ? "positive" : "neutral" } }),
		ci: { label: text("ciStatusLabel", ciStatus), tone: CI_TONES[ciStatus] },
		hasConflict: mergeConflict === "conflicting",
	};
}

function FactChip({ fact }: { readonly fact: Fact | undefined }) {
	if (fact === undefined) return null;
	return (
		<Chip.Root data-hub-pr-fact="" density="compact" semantic={fact.tone} variant="soft">
			<Chip.Label>{fact.label}</Chip.Label>
		</Chip.Root>
	);
}

function ConflictChip() {
	const text = useTexts();
	return (
		<Chip.Root data-hub-pr-fact="" density="compact" semantic="negative" variant="soft">
			<WarningIcon />
			<Chip.Label>{text("mergeConflictLabel")}</Chip.Label>
		</Chip.Root>
	);
}

/** On a task's card: all of it as chips. */
export function PrFacts({ prSync }: { readonly prSync: PrSyncSnapshot }) {
	const { pr, ci, hasConflict } = usePrFacts(prSync);
	return (
		<span className={hubStyles.prSyncRow} data-hub-pr={prSync.status}>
			<FactChip fact={pr} />
			<FactChip fact={ci} />
			{hasConflict ? <ConflictChip /> : null}
		</span>
	);
}

/** A page of the pull request's host, in a tab of its own. */
export function OutLink({ href, children }: { readonly href: string; readonly children: ReactNode }) {
	return (
		<ButtonLink
			density="compact"
			hierarchy="tertiary"
			href={href}
			iconStart={<OpenInNewIcon />}
			rel="noopener noreferrer"
			target="_blank"
		>
			{children}
		</ButtonLink>
	);
}

export function CopyValue({ label, value }: { readonly label: string; readonly value: string }) {
	const text = useTexts();
	return (
		<CopyButton
			aria-label={label}
			copiedLabel={text("copied")}
			density="compact"
			errorLabel={text("copyFailed")}
			value={value}
		/>
	);
}

/** The address of the run's pull request, where it is one to link to. */
export function prAddressOf({ prUrl }: Pick<DevflowRun, "prUrl">): string | null {
	return prUrl !== null && isHttpsUrl(prUrl) ? prUrl : null;
}

/** What there is to show of a run, or null where there is nothing. */
function knownOf(run: DevflowRun) {
	const { branch, prSync, sessionId } = run;
	const known = {
		hasBranch: branch !== "",
		prUrl: prAddressOf(run),
		checks: prSync?.status === "synced" ? prSync : null,
	};
	const hasRows = known.hasBranch || known.prUrl !== null || known.checks !== null;
	const hasSession = sessionId !== null && isSessionId(sessionId);
	return hasRows || hasSession ? { ...known, hasRows } : null;
}

/** The strip just before a run's gate. */
export function RunFacts({ run }: { readonly run: DevflowRun }) {
	const text = useTexts();
	const known = knownOf(run);
	if (known === null) return null;
	const { hasRows, hasBranch, prUrl, checks } = known;
	const { prSync } = run;
	const links = prUrl === null ? null : prLinksOf(prUrl);
	return (
		<div className={styles.strip} data-hub-run-facts="">
			{hasRows ? (
				<dl aria-label={text("runFacts")} className={styles.facts} data-hub-pr={prSync?.status}>
					{hasBranch ? <BranchFact run={run} /> : null}
					{prUrl === null ? null : <PrFact links={links} prSync={prSync} prUrl={prUrl} />}
					{checks === null ? null : <CiFact links={links} prSync={checks} />}
				</dl>
			) : null}
			<FactsFoot isSyncable={prUrl !== null} run={run} />
		</div>
	);
}

type FactRowProps = { readonly fact: "branch" | "pr" | "ci"; readonly name: string; readonly children: ReactNode };

function FactRow({ fact, name, children }: FactRowProps) {
	return (
		<div className={styles.fact} data-hub-fact={fact}>
			<dt>{name}</dt>
			<dd>{children}</dd>
		</div>
	);
}

function BranchFact({ run: { branch, baseBranch, repoKey } }: { readonly run: DevflowRun }) {
	const text = useTexts();
	return (
		<FactRow fact="branch" name={text("factBranch")}>
			<span className={styles.branch}>
				{baseBranch === null ? null : (
					<>
						<code>{baseBranch}</code>
						{" ← "}
					</>
				)}
				<code>{branch}</code>
			</span>
			{repoKey === null ? null : <span className={hubStyles.muted}>{repoKey}</span>}
			<CopyValue label={text("copyBranch")} value={branch} />
		</FactRow>
	);
}

type PrFactProps = {
	readonly prUrl: string;
	readonly prSync: PrSyncSnapshot | null;
	readonly links: PrLinks | null;
};

function PrFact({ prUrl, prSync, links }: PrFactProps) {
	const text = useTexts();
	return (
		<FactRow fact="pr" name={text("factPr")}>
			{prSync === null ? null : <PrChip prSync={prSync} />}
			{links === null ? (
				<OutLink href={prUrl}>{text("openPr")}</OutLink>
			) : (
				<>
					<OutLink href={links.pull}>{text("openPrNumber", links.number)}</OutLink>
					<OutLink href={links.files}>{text("openDiff")}</OutLink>
				</>
			)}
			<CopyValue label={text("copyPrUrl")} value={prUrl} />
		</FactRow>
	);
}

function PrChip({ prSync }: { readonly prSync: PrSyncSnapshot }) {
	return <FactChip fact={usePrFacts(prSync).pr} />;
}

function CiFact({ prSync, links }: { readonly prSync: PrSyncSnapshot; readonly links: PrLinks | null }) {
	const text = useTexts();
	const { ci, hasConflict } = usePrFacts(prSync);
	const { checksPassed, checksFailed, checksPending, checksTotal } = prSync;
	return (
		<FactRow fact="ci" name={text("factCi")}>
			<FactChip fact={ci} />
			{checksTotal > 0 ? (
				<span>{text("checkCounts", checksPassed, checksFailed, checksPending, checksTotal)}</span>
			) : null}
			{links === null ? null : <OutLink href={links.checks}>{text("openChecks")}</OutLink>}
			{hasConflict ? <ConflictChip /> : null}
		</FactRow>
	);
}

/** When gh was asked last, the button that asks it again, and the run's session. */
function FactsFoot({ run, isSyncable }: { readonly run: DevflowRun; readonly isSyncable: boolean }) {
	const text = useTexts();
	const { hub } = useHub();
	const action = useAction();
	const { runId, prSync, sessionId } = run;
	return (
		<>
			<div className={styles.foot}>
				{prSync === null ? null : <span className={hubStyles.muted}>{text("checkedAt", prSync.checkedAtMs)}</span>}
				{isSyncable ? (
					<Button
						density="compact"
						hierarchy="tertiary"
						iconStart={<RefreshIcon />}
						onClick={() => void action.run((context) => hub.syncPrStatus({ runId }, context))}
						pending={action.pending}
					>
						{text("syncPr")}
					</Button>
				) : null}
				<SessionLink sessionId={sessionId} />
			</div>
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</>
	);
}

/** In the coding rail: the state of the pull request and how many checks passed, in a few words. */
export function RunFactsLine({ prSync }: { readonly prSync: PrSyncSnapshot }) {
	const text = useTexts();
	const { pr, ci, hasConflict } = usePrFacts(prSync);
	const { checksPassed, checksTotal, ciStatus } = prSync;
	const words = checksTotal > 0 ? text("ciShort", checksPassed, checksTotal) : ci?.label;
	return (
		<>
			{pr === undefined ? null : <span data-tone={pr.tone}>{pr.label}</span>}
			{ci === undefined || (checksTotal === 0 && ciStatus === "unknown") ? null : (
				<span data-tone={ci.tone}>{words}</span>
			)}
			{hasConflict ? (
				<span aria-label={text("mergeConflictLabel")} data-tone="negative" role="img">
					<WarningIcon />
				</span>
			) : null}
		</>
	);
}
