// The sample project that an empty hub offers: one of everything the hub shows, about nobody's work. It is written
// whole or not at all, and once: its id is always the same.

import type { ProjectId } from "../contract.ts";
import type { AdrDraft, DevflowStage, Diagram, SampleProjectAnswer, SpecDraft, StageKey } from "../own.ts";
import { addRun } from "./devflow-writes.ts";
import { adrOf, createProject, specOf, type Write } from "./project-writes.ts";
import { addTasks } from "./task-writes.ts";

export const SAMPLE_PROJECT_ID = "sample-offline-search" as ProjectId;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

const PROJECT = {
	projectId: SAMPLE_PROJECT_ID,
	briefId: null,
	title: "Offline Search Index",
	summary: "Full-text search over local notes that answers at once, without a network.",
	background: [
		"## Why",
		"",
		"Finding a note means scanning every file, which takes seconds and grows with each note.",
		"",
		"## Scope",
		"",
		"- Index the notes on this device, and keep the index up to date as they change.",
		"- Leave ranking by meaning and sharing between devices for later.",
	].join("\n"),
};

const SPECS: readonly SpecDraft[] = [
	{ title: "Query latency under 100 ms", detail: "95 of 100 queries over 50,000 notes answer within 100 ms." },
	{ title: "Incremental index updates", detail: "A saved note is found within a second; no full rebuild." },
	{ title: "Zero network dependency", detail: "Indexing and searching work with the network switched off." },
];

const ADRS: readonly AdrDraft[] = [
	{
		title: "Use SQLite FTS5 for the index",
		status: "accepted",
		context: "The index must live in one local file and survive a crash in the middle of an update.",
		decision: "Keep the index in an SQLite FTS5 table next to the notes' own rows.",
		rationale: "Transactions, prefix queries and BM25 ranking come with it, and there is no server to run.",
		alternatives: "A search server: too heavy for one device. An index of our own: months of work.",
	},
	{
		title: "Store tokenizer config per index version",
		status: "proposed",
		context: "A changed tokenizer makes the words that are already indexed unfindable.",
		decision: "Record the tokenizer's settings with each index version, and rebuild when they differ.",
	},
];

const DIAGRAM: Diagram = {
	title: "How a query is answered",
	direction: "lr",
	nodes: [
		{ id: "reader", label: "Reader", subtitle: "types a query", kind: "actor" },
		{ id: "search", label: "Search service", subtitle: "parses and ranks", kind: "service" },
		{ id: "fresh", label: "Index current?", subtitle: "tokenizer version", kind: "decision" },
		{ id: "index", label: "FTS5 index", subtitle: "SQLite", kind: "store" },
		{ id: "results", label: "Results", subtitle: "with snippets", kind: "artifact" },
	],
	edges: [
		{ id: "asks", from: "reader", to: "search", label: "query" },
		{ id: "checks", from: "search", to: "fresh", label: "" },
		{ id: "reads", from: "fresh", to: "index", label: "yes" },
		{ id: "gives", from: "index", to: "results", label: "matches" },
	],
};

/** The day `offsetDays` after `atMs`, as `YYYY-MM-DD` (UTC). */
const isoDayOffset = (atMs: number, offsetDays: number): string =>
	new Date(atMs + offsetDays * DAY_MS).toISOString().slice(0, 10);

/** A card in each column; the one in the backlog has no days yet. */
function cards(atMs: number) {
	const days = (start: number, due: number) => ({
		startDate: isoDayOffset(atMs, start),
		dueDate: isoDayOffset(atMs, due),
	});
	return [
		{ title: "Define the index schema", column: "done", priority: "high", tags: ["index"], ...days(-5, -2) },
		{ title: "Index notes as they change", column: "in_progress", priority: "high", tags: ["index"], ...days(-2, 3) },
		{ title: "Highlight matches in results", column: "review", priority: "medium", tags: ["ui"], ...days(-1, 2) },
		{ title: "Search by tag and date", column: "backlog", priority: "low", tags: ["later"] },
	] as const;
}

const stage = (name: StageKey, status: DevflowStage["status"], summary = ""): DevflowStage => ({
	stage: name,
	status,
	summary,
});

const STAGES: readonly DevflowStage[] = [
	stage("plan", "passed", "Update the index in the same transaction as the note."),
	stage("implement", "passed", "Triggers keep the index in step with the notes."),
	stage("verify", "passed", "All 24 tests pass; slowest query 41 ms."),
	stage("review", "active", "Ready for your review."),
	stage("pr", "pending"),
];

/** Adds the run that waits at its review for the owner, who approved its plan an hour ago. */
const addWaitingRun = (write: Write) =>
	addRun(
		write,
		{
			projectId: SAMPLE_PROJECT_ID,
			title: "Incremental FTS5 indexer",
			branch: "feat/incremental-fts5-indexer",
			prUrl: "https://example.com/pull/42",
			preset: "standard",
		},
		{
			currentStage: "review",
			gateStatus: "awaiting_approval",
			testsPassed: 24,
			testsTotal: 24,
			stages: [...STAGES],
			decisions: [
				{
					action: "approve",
					stage: "plan",
					note: "Good plan. Keep the triggers small.",
					actor: "owner",
					overrideMustFix: false,
					atMs: write.atMs - HOUR_MS,
				},
			],
		},
	);

/** Writes the sample, unless the hub holds it already. */
export async function loadSampleProject(write: Write): Promise<SampleProjectAnswer> {
	const held = await write.transaction.get(write.tables.projects, { projectId: SAMPLE_PROJECT_ID });
	if (held !== undefined) return { projectId: SAMPLE_PROJECT_ID, created: false };
	await createProject(write, {
		...PROJECT,
		specs: SPECS.map((spec) => specOf(spec)),
		adrs: ADRS.map((adr) => adrOf(adr, write.atMs)),
		diagram: DIAGRAM,
	});
	await addTasks(
		write,
		SAMPLE_PROJECT_ID,
		cards(write.atMs).map(({ tags, ...card }) => ({ ...card, tags: [...tags] })),
	);
	await addWaitingRun(write);
	return { projectId: SAMPLE_PROJECT_ID, created: true };
}
