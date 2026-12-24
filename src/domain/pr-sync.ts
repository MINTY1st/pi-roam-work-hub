// What the host's `gh` may be asked about, and what its answer comes to. Both sides are foreign text: an address
// reaches the command line only as this file writes it anew, and an answer counts only as far as it is recognized.
import type { CiRollupStatus, PrSyncSnapshot } from "../own.ts";

const HOST = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
/** A leading hyphen would make an option of a name, so neither name has one. */
const PULL = /^\/([A-Za-z0-9][A-Za-z0-9._-]{0,99})\/([A-Za-z0-9][A-Za-z0-9._-]{0,99})\/pull\/([1-9]\d{0,7})\/?$/;

export interface ParsedPrUrl {
	readonly host: string;
	readonly owner: string;
	readonly repository: string;
	readonly number: number;
	readonly canonicalUrl: string;
}

/** The hosts of a comma-separated list, without those not spelled as a host name. */
export function allowedHosts(text: string | undefined): string[] {
	return (text ?? "")
		.split(",")
		.map((host) => host.trim().toLowerCase())
		.filter((host) => HOST.test(host));
}

/** The parts of a pull request's address, or `null` for any other. The whole text is matched: `URL` mends too much. */
export function parseGitHubPrUrl(prUrl: string, extraHosts: readonly string[] = []): ParsedPrUrl | null {
	const [, host = "", path = ""] = /^https:\/\/([^/]+)(\/.*)$/.exec(prUrl) ?? [];
	if (host !== "github.com" && !(extraHosts.includes(host) && HOST.test(host))) return null;
	const [, owner = "", repository = "", number = ""] = PULL.exec(path) ?? [];
	if (number === "" || owner.includes("..") || repository.includes("..")) return null;
	const canonicalUrl = `https://${host}/${owner}/${repository}/pull/${number}`;
	return { host, owner, repository, number: Number(number), canonicalUrl };
}

export interface PrLinks {
	readonly number: number;
	readonly pull: string;
	readonly files: string;
	readonly checks: string;
}

/** The pages of a pull request on github.com, or `null` for any other address. */
export function prLinksOf(prUrl: string): PrLinks | null {
	const parsed = parseGitHubPrUrl(prUrl);
	if (parsed === null) return null;
	const { number, canonicalUrl: pull } = parsed;
	return { number, pull, files: `${pull}/files`, checks: `${pull}/checks` };
}

type CheckOutcome = "passed" | "failed" | "pending" | "unknown";
const OUTCOMES: Readonly<Record<Exclude<CheckOutcome, "unknown">, readonly string[]>> = {
	passed: ["SUCCESS", "NEUTRAL", "SKIPPED"],
	failed: ["FAILURE", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE", "STALE", "ERROR"],
	pending: ["IN_PROGRESS", "QUEUED", "PENDING", "WAITING", "REQUESTED", "EXPECTED"],
};

const fieldsOf = (value: unknown): Readonly<Record<string, unknown>> =>
	typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};

/** A check run says how it ended in `conclusion`, empty until then; a commit status has only `state`. */
function outcomeOf(check: unknown): CheckOutcome {
	const { conclusion, status, state } = fieldsOf(check);
	const word = [conclusion, state, status].find((said) => typeof said === "string" && said !== "");
	for (const outcome of ["passed", "failed", "pending"] as const)
		if (OUTCOMES[outcome].includes(word as string)) return outcome;
	return "unknown";
}

function rollup(
	checks: unknown,
): Pick<PrSyncSnapshot, "ciStatus" | "checksPassed" | "checksFailed" | "checksPending" | "checksTotal"> {
	const outcomes = Array.isArray(checks) ? checks.map(outcomeOf) : [];
	const count = (outcome: CheckOutcome) => outcomes.filter((each) => each === outcome).length;
	const counts = {
		checksPassed: count("passed"),
		checksFailed: count("failed"),
		checksPending: count("pending"),
		checksTotal: outcomes.length,
	};
	const status = (): CiRollupStatus => {
		if (!Array.isArray(checks)) return "unknown";
		if (outcomes.length === 0) return "none";
		if (counts.checksFailed > 0) return "failing";
		if (counts.checksPending > 0) return "pending";
		return counts.checksPassed === outcomes.length ? "passing" : "unknown";
	};
	return { ciStatus: status(), ...counts };
}

const PR_STATE = { OPEN: "open", CLOSED: "closed", MERGED: "merged" } as const;
const CONFLICTS = { MERGEABLE: "clean", CONFLICTING: "conflicting" } as const;
const named = <Values extends object>(values: Values, key: unknown): Values[keyof Values] | undefined =>
	typeof key === "string" && Object.hasOwn(values, key) ? values[key as keyof Values] : undefined;

/** A snapshot that knows nothing of the pull request, with why. */
export function noPrView(
	status: Exclude<PrSyncSnapshot["status"], "synced">,
	message: string,
	checkedAtMs: number,
): PrSyncSnapshot {
	return { status, message, ...rollup(undefined), mergeConflict: "unknown", checkedAtMs };
}

/** What `gh pr view --json` answered. */
export function normalizeGhPrView(raw: unknown, checkedAtMs: number): PrSyncSnapshot {
	const { state, isDraft, mergeable, headRefOid, statusCheckRollup } = fieldsOf(raw);
	const prState = named(PR_STATE, state);
	if (prState === undefined) return noPrView("error", "unexpected answer from gh", checkedAtMs);
	return {
		status: "synced",
		prState,
		isDraft: isDraft === true,
		...rollup(statusCheckRollup),
		mergeConflict: named(CONFLICTS, mergeable) ?? "unknown",
		...(typeof headRefOid === "string" ? { headSha: headRefOid } : {}),
		checkedAtMs,
	};
}
