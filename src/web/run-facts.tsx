import { Button, ButtonLink, Chip, CopyButton } from "@earendil-works/elanor-react";
import { ErrorLine, OpenInNewIcon, RefreshIcon, useAction, WarningIcon } from "@earendil-works/pi-roam/v1/web";
import { isHttpsUrl, isSessionId } from "../domain/domain.ts";
import { prLinksOf } from "../domain/pr-sync.ts";
import type { DevflowRun, PrSyncSnapshot } from "../own.ts";
import { SessionLink, useHub, useTexts } from "./hub-kit.tsx";
import factsStyle from "./run-facts.module.css";
import styles from "./work-hub.module.css";

const CI_TONES = {
	passing: "positive",
	failing: "negative",
	pending: "warning",
	none: "neutral",
	unknown: "neutral",
} as const;

type Fact = { readonly label: string; readonly tone: "neutral" | "positive" | "warning" | "negative" };

type PrFactsProps = { readonly prSync: PrSyncSnapshot; readonly part?: "pr" | "ci" };

export function PrFacts({ prSync, part }: PrFactsProps) {
	const text = useTexts();
	const { status, ciStatus, mergeConflict } = prSync;
	const facts: Fact[] = [];
	if (status === "synced") {
		const state = pullState(prSync);
		if (part !== "ci" && state !== undefined)
			facts.push({ label: text("prStateLabel", state), tone: state === "merged" ? "positive" : "neutral" });
		if (part !== "pr") facts.push({ label: text("ciStatusLabel", ciStatus), tone: CI_TONES[ciStatus] });
	} else facts.push({ label: text("prSyncFallback", status), tone: "warning" });
	const hasConflict = part !== "pr" && status === "synced" && mergeConflict === "conflicting";
	return (
		<span className={styles.prSyncRow} data-hub-pr={status}>
			{facts.map(({ label, tone }) => (
				<Chip.Root data-hub-pr-fact="" density="compact" key={label} semantic={tone} variant="soft">
					<Chip.Label>{label}</Chip.Label>
				</Chip.Root>
			))}
			{hasConflict ? (
				<Chip.Root data-hub-pr-fact="" density="compact" semantic="negative" variant="soft">
					<WarningIcon />
					<Chip.Label>{text("mergeConflictLabel")}</Chip.Label>
				</Chip.Root>
			) : null}
		</span>
	);
}

export const safePrUrl = (value: string | null) => (value !== null && isHttpsUrl(value) ? value : null);

export function CopyFact({ label, value }: { readonly label: string; readonly value: string }) {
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

function pullState({ prState, isDraft }: PrSyncSnapshot) {
	return prState === "open" && isDraft ? "draft" : prState;
}

/** A rail row only needs the short text, with the same outcomes as the task chips. */
export function RunFactsLine({ prSync }: { readonly prSync: PrSyncSnapshot }) {
	const text = useTexts();
	const { status, ciStatus, checksPassed, checksTotal, mergeConflict } = prSync;
	if (status !== "synced")
		return (
			<span className={factsStyle.summary} data-tone="warning">
				{text("prSyncFallback", status)}
			</span>
		);
	const state = pullState(prSync);
	return (
		<span className={factsStyle.summary}>
			{state === undefined ? null : (
				<span data-tone={state === "merged" ? "positive" : "neutral"}>{text("prShort", state)} </span>
			)}
			<span data-tone={CI_TONES[ciStatus]}>
				{checksTotal > 0 ? text("ciShort", checksPassed, checksTotal) : text("ciStatusLabel", ciStatus)}
			</span>
			{mergeConflict === "conflicting" ? (
				<span role="img" data-tone="negative" aria-label={text("mergeConflictLabel")}>
					⚠
				</span>
			) : null}
		</span>
	);
}

type RunProps = { readonly run: DevflowRun };

/** The same evidence immediately before the decision, wherever the gate is opened. */
export function RunFacts({ run }: RunProps) {
	const { branch, prSync, sessionId } = run;
	const pull = safePrUrl(run.prUrl);
	const hasRows = branch !== "" || pull !== null || prSync?.status === "synced";
	const hasSession = sessionId !== null && isSessionId(sessionId);
	if (!hasRows && !hasSession) return null;
	return (
		<div className={factsStyle.strip} data-hub-run-facts="">
			{hasRows ? <FactRows run={run} pull={pull} /> : null}
			{hasSession || prSync !== null || pull !== null ? <FactsFoot run={run} canSync={pull !== null} /> : null}
		</div>
	);
}

function FactRows({ run, pull }: RunProps & { readonly pull: string | null }) {
	const text = useTexts();
	const { branch, prSync } = run;
	const links = pull === null ? null : prLinksOf(pull);
	return (
		<dl aria-label={text("runFacts")}>
			{branch === "" ? null : <BranchRow run={run} />}
			{pull === null ? null : (
				<div data-hub-fact="pr">
					<dt>{text("factPr")}</dt>
					<dd>
						{prSync === null ? null : <PrFacts prSync={prSync} part="pr" />}
						<ExternalLink
							href={links?.pull ?? pull}
							label={links === null ? text("openPr") : text("openPrNumber", links.number)}
						/>
						{links === null ? null : <ExternalLink href={links.files} label={text("openDiff")} />}
						<CopyFact label={text("copyPrUrl")} value={pull} />
					</dd>
				</div>
			)}
			{prSync?.status === "synced" ? <CheckRow prSync={prSync} checks={links?.checks} /> : null}
		</dl>
	);
}

function BranchRow({ run: { branch, baseBranch, repoKey } }: RunProps) {
	const text = useTexts();
	return (
		<div data-hub-fact="branch">
			<dt>{text("factBranch")}</dt>
			<dd>
				<code className={styles.branch}>
					{baseBranch === null ? null : `${baseBranch} ← `}
					{branch}
				</code>
				{repoKey === null ? null : <span className={styles.muted}>{repoKey}</span>}
				<CopyFact label={text("copyBranch")} value={branch} />
			</dd>
		</div>
	);
}

function CheckRow({ prSync, checks }: { readonly prSync: PrSyncSnapshot; readonly checks: string | undefined }) {
	const text = useTexts();
	const { checksPassed, checksFailed, checksPending, checksTotal } = prSync;
	return (
		<div data-hub-fact="ci">
			<dt>{text("factCi")}</dt>
			<dd>
				<PrFacts prSync={prSync} part="ci" />
				{checksTotal > 0 ? (
					<span>{text("checkCounts", checksPassed, checksFailed, checksPending, checksTotal)}</span>
				) : null}
				{checks === undefined ? null : <ExternalLink href={checks} label={text("openChecks")} />}
			</dd>
		</div>
	);
}

function ExternalLink({ href, label }: { readonly href: string; readonly label: string }) {
	return (
		<ButtonLink
			density="compact"
			hierarchy="tertiary"
			href={href}
			iconStart={<OpenInNewIcon />}
			rel="noopener noreferrer"
			target="_blank"
		>
			{label}
		</ButtonLink>
	);
}

function FactsFoot({ run: { runId, sessionId, prSync }, canSync }: RunProps & { readonly canSync: boolean }) {
	const text = useTexts();
	const { hub } = useHub();
	const action = useAction();
	return (
		<>
			<div className={styles.prSyncRow}>
				{prSync === null ? null : <span className={styles.muted}>{text("checkedAt", prSync.checkedAtMs)}</span>}
				{canSync ? (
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
