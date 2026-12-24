import { Chip, CopyButton } from "@earendil-works/elanor-react";
import { WarningIcon } from "@earendil-works/pi-roam/v1/web";
import { isHttpsUrl } from "../domain/domain.ts";
import type { PrSyncSnapshot } from "../own.ts";
import { useTexts } from "./hub-kit.tsx";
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

export function PrFacts({ prSync }: { readonly prSync: PrSyncSnapshot }) {
	const text = useTexts();
	const { status, prState, isDraft, ciStatus, mergeConflict } = prSync;
	const facts: Fact[] = [];
	if (status === "synced") {
		const state = prState === "open" && isDraft ? "draft" : prState;
		if (state !== undefined)
			facts.push({ label: text("prStateLabel", state), tone: state === "merged" ? "positive" : "neutral" });
		facts.push({ label: text("ciStatusLabel", ciStatus), tone: CI_TONES[ciStatus] });
	} else facts.push({ label: text("prSyncFallback", status), tone: "warning" });
	const hasConflict = status === "synced" && mergeConflict === "conflicting";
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
