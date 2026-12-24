// How a pull request is now, as the host's `gh` says. No shell, one fixed command, and of the run only the address that
// `parseGitHubPrUrl` wrote anew. It never throws: without `gh`, or when it fails, the snapshot says so.

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { redactSecrets } from "../domain/mirror-markdown.ts";
import { allowedHosts, noPrView, normalizeGhPrView, parseGitHubPrUrl } from "../domain/pr-sync.ts";
import type { PrSyncSnapshot } from "../own.ts";

const FIELDS = "number,state,isDraft,mergeable,mergeStateStatus,headRefName,headRefOid,statusCheckRollup,url";
const TIMEOUT_MS = 10_000;

/** Runs `gh` with `words`; tests bring their own. */
export type GhExec = (
	words: readonly string[],
	signal?: AbortSignal,
) => Promise<{ readonly stdout: string; readonly stderr: string }>;

const runFile = promisify(execFile);
const execGh: GhExec = (words, signal) =>
	runFile("gh", [...words], { timeout: TIMEOUT_MS, maxBuffer: 512 * 1024, shell: false, encoding: "utf8", signal });

type Environment = Readonly<Record<string, string | undefined>>;

export interface GhOptions {
	readonly exec?: GhExec;
	readonly environment?: Environment;
	readonly signal?: AbortSignal | undefined;
}

const isDisabled = ({ PI_ROAM_WORK_HUB_DISABLE_GH_SYNC: setting }: Environment): boolean =>
	setting === "1" || setting === "true";

/** Whether `gh` may be asked about this address without anyone's click. */
export const isSyncable = (prUrl: string | null, environment: Environment = process.env): prUrl is string =>
	prUrl !== null &&
	!isDisabled(environment) &&
	parseGitHubPrUrl(prUrl, allowedHosts(environment.PI_ROAM_WORK_HUB_GH_HOSTS)) !== null;

const SIGNED_OUT = /not logged in|gh auth login|authentication failed|\b401\b/i;

interface ExecFailure {
	readonly code?: unknown;
	readonly killed?: unknown;
	readonly signal?: unknown;
	readonly stderr?: unknown;
	readonly message?: unknown;
}

function failureOf(error: unknown, atMs: number): PrSyncSnapshot {
	const { code, killed, signal, stderr, message } = (error ?? {}) as ExecFailure;
	if (code === "ENOENT") return noPrView("unavailable", "gh CLI unavailable", atMs);
	const said = typeof stderr === "string" && stderr.trim() !== "" ? stderr : String(message ?? "gh failed");
	if (SIGNED_OUT.test(said)) return noPrView("unauthenticated", "gh CLI not authenticated", atMs);
	if (killed === true || code === "ETIMEDOUT" || signal === "SIGTERM")
		return noPrView("error", "gh pr view timed out", atMs);
	return noPrView("error", redactSecrets(said).replace(/\s+/g, " ").trim().slice(0, 160), atMs);
}

export async function syncPr(
	prUrl: string,
	{ exec = execGh, environment = process.env, signal }: GhOptions = {},
): Promise<PrSyncSnapshot> {
	if (isDisabled(environment)) return noPrView("unavailable", "gh CLI unavailable", Date.now());
	const parsed = parseGitHubPrUrl(prUrl, allowedHosts(environment.PI_ROAM_WORK_HUB_GH_HOSTS));
	if (parsed === null) return noPrView("error", "not a GitHub pull request URL", Date.now());
	try {
		const { stdout } = await exec(["pr", "view", parsed.canonicalUrl, "--json", FIELDS], signal);
		return normalizeGhPrView(JSON.parse(stdout), Date.now());
	} catch (error) {
		if (error instanceof SyntaxError) return noPrView("error", "unexpected answer from gh", Date.now());
		return failureOf(error, Date.now());
	}
}
