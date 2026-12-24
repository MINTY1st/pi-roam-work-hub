// The hub as Markdown files, for whoever reads the folder it is mirrored to (`mirror-writer.ts`). Every text passes
// `redactSecrets` before anything else: escaping a token first would hide it from the patterns.

import { type Adr, type DevflowRun, type Project, TASK_COLUMNS, type Task, type WorkHubSnapshot } from "../own.ts";
import { issueKeysOf, latestRunForTask } from "./board-logic.ts";
import { sortedRuns } from "./devflow-logic.ts";
import { markdownLine } from "./domain.ts";

const REDACTED = "[REDACTED]";
const SECRETS = [
	/gh[pousr]_[A-Za-z0-9_]{12,}/g,
	/github_pat_[A-Za-z0-9_]{12,}/g,
	/npm_[A-Za-z0-9]{12,}/g,
	// Not the end of a word, as in "task-management-board".
	/(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{12,}/g,
	/xox[abprs]-[A-Za-z0-9-]{12,}/g,
	/AKIA[0-9A-Z]{16}/g,
	/AIza[A-Za-z0-9_-]{20,}/g,
	/glpat-[A-Za-z0-9_-]{12,}/g,
	/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}(?:\.[A-Za-z0-9_-]+)?/g,
	/\bBearer\s+[A-Za-z0-9._~+/-]{16,}=*/gi,
	// A key whose end was cut off is one still, so then the rest of the text goes.
	/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
];

/** `text` with whatever looks like a token or a private key masked. */
export const redactSecrets = (text: string): string =>
	SECRETS.reduce((masked, pattern) => masked.replace(pattern, REDACTED), text);

const line = (text: string): string => markdownLine(redactSecrets(text)).replaceAll("\\[REDACTED\\]", REDACTED);

/** A longer text as a quote, so that its own headings are none of the file's. */
const quote = (text: string): string[] => {
	const kept = redactSecrets(text).trim();
	return kept === "" ? [] : [...kept.split(/\r?\n/).map((each) => (each === "" ? ">" : `> ${each}`)), ""];
};

const SLUG_LENGTH = 64;
const plainName = (text: string): string =>
	text
		.replace(/[^A-Za-z0-9._-]+/g, "-")
		.replace(/\.{2,}/g, ".")
		.replace(/^[^A-Za-z0-9]+/, "")
		.slice(0, SLUG_LENGTH);

/** A folder's name for a project, not among `used` in whichever case: some file systems fold it. */
export function safeProjectSlug(
	{ briefId, projectId }: Pick<Project, "briefId" | "projectId">,
	used: ReadonlySet<string>,
): string {
	const taken = new Set([...used].map((name) => name.toLowerCase()));
	const base = plainName(redactSecrets(briefId ?? projectId)) || plainName(projectId) || "project";
	const withEnd = (end: string) => `${base.slice(0, SLUG_LENGTH - end.length)}${end}`;
	const ownEnd = `-${plainName(projectId).slice(0, 8)}`;
	let slug = base;
	for (let i = 1; taken.has(slug.toLowerCase()); i++) slug = withEnd(i === 1 ? ownEnd : `${ownEnd}-${i}`);
	return slug;
}

const NOTICE = "<!-- Auto-generated read-only mirror by Pi Roam Work Hub. Do not edit manually. -->";
const file = (lines: readonly string[]): string => `${[NOTICE, "", ...lines].join("\n").trimEnd()}\n`;
const some = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;
/** `lines`, or that there is nothing. */
const orNone = (lines: readonly string[], none: string): readonly string[] => (lines.length === 0 ? [none] : lines);

function indexFile(snapshot: WorkHubSnapshot, slugs: ReadonlyMap<string, string>): string {
	const { projects, tasks, devflows, summary } = snapshot;
	const titles = new Map<string, string>(projects.map(({ projectId, title }) => [projectId, title]));
	const projectLine = ({ projectId, title, status, briefId, specs, adrs }: Project): string => {
		const open = tasks.filter((task) => task.projectId === projectId && task.column !== "done").length;
		const facts = [
			status,
			...(briefId === null ? [] : [`brief \`${redactSecrets(briefId)}\``]),
			some(specs.length, "spec"),
			some(adrs.length, "decision record"),
			some(open, "open task"),
		];
		return `- [${line(title)}](projects/${slugs.get(projectId)}/README.md): ${facts.join(", ")}`;
	};
	const runLine = (run: DevflowRun): string => {
		const state = run.executionState === "failed" ? "failed" : run.gateStatus;
		return `- ${line(run.title)} (${line(titles.get(run.projectId) ?? "")}): ${state} at ${run.currentStage}`;
	};
	return file([
		"# Work Hub",
		"",
		`- Active projects: ${summary.activeProjectsCount}`,
		`- Tasks in progress: ${summary.inProgressTasksCount}`,
		`- Waiting for approval: ${summary.pendingApprovalsCount}`,
		"",
		"## Projects",
		"",
		...orNone(projects.map(projectLine), "No projects."),
		"",
		"## Pipelines that need the owner",
		"",
		...orNone(sortedRuns(devflows).urgent.map(runLine), "None."),
	]);
}

function readmeFile({ title, status, briefId, summary, background }: Project): string {
	return file([
		`# ${line(title)}`,
		"",
		`- Status: ${status}`,
		...(briefId === null ? [] : [`- Brief: \`${redactSecrets(briefId)}\``]),
		"- [Specs](specs.md)",
		"- [Decision records](adrs.md)",
		"- [Tasks](tasks.md)",
		"",
		...(summary.trim() === "" ? [] : [line(summary), ""]),
		...(background.trim() === "" ? [] : ["## Background", "", ...quote(background)]),
	]);
}

function specsFile({ title, specs }: Project): string {
	const sections = specs.flatMap((spec) => [`## ${line(spec.title)}`, "", ...quote(spec.detail)]);
	return file([`# Specs of ${line(title)}`, "", ...orNone(sections, "None.")]);
}

function adrSection(adr: Adr): string[] {
	const parts = [
		["Context", adr.context],
		["Decision", adr.decision],
		["Rationale", adr.rationale],
		["Alternatives", adr.alternatives],
	] as const;
	const written = parts.filter(([, text]) => text.trim() !== "");
	const day = new Date(adr.updatedAtMs).toISOString().slice(0, 10);
	return [
		`### ${line(adr.title)}`,
		"",
		`- Status: ${adr.status}`,
		`- Updated: ${day}`,
		...written.map(([name, text]) => `- ${name}: ${line(text)}`),
		"",
	];
}

function adrsFile({ title, adrs }: Project): string {
	const isHistory = ({ status }: Adr) => status === "superseded" || status === "deprecated";
	const current = adrs.filter((adr) => !isHistory(adr)).flatMap(adrSection);
	const history = adrs.filter(isHistory).flatMap(adrSection);
	return file([
		`# Decision records of ${line(title)}`,
		"",
		"## Current",
		"",
		...orNone(current, "None."),
		"",
		"## History",
		"",
		...orNone(history, "None."),
	]);
}

function taskLines(task: Task, key: string, run: DevflowRun | undefined): string[] {
	const { priority, startDate, dueDate, tags } = task;
	const facts = [
		priority,
		...(startDate === null ? [] : [`from ${startDate}`]),
		...(dueDate === null ? [] : [`due ${dueDate}`]),
	];
	const marks = tags.map((tag) => ` #${line(tag)}`).join("");
	const lines = [`- **${line(key)}** ${line(task.title)} (${facts.join(", ")})${marks}`];
	if (run === undefined) return lines;
	const state = run.managed ? run.executionState : run.gateStatus;
	const pull = run.prUrl === null ? "" : `, ${redactSecrets(run.prUrl)}`;
	const said = run.stages.find(({ stage }) => stage === run.currentStage)?.summary ?? "";
	return [...lines, `  - Pipeline: ${state} at ${run.currentStage}${pull}${said === "" ? "" : `: ${line(said)}`}`];
}

function tasksFile(project: Project, snapshot: WorkHubSnapshot): string {
	const own = snapshot.tasks.filter(({ projectId }) => projectId === project.projectId);
	const keys = issueKeysOf(own, [project]);
	const columns = TASK_COLUMNS.flatMap((column) => {
		const there = own.filter((task) => task.column === column).toSorted((left, right) => left.order - right.order);
		const lines = there.flatMap((task) =>
			taskLines(task, keys.get(task.taskId) ?? "", latestRunForTask(snapshot.devflows, task.taskId)),
		);
		return [`## ${column}`, "", ...orNone(lines, "None."), ""];
	});
	return file([`# Tasks of ${line(project.title)}`, "", ...columns]);
}

/** Every file of the mirror, by its path in there with `/` between folders. */
export function renderMirrorBundle(snapshot: WorkHubSnapshot): ReadonlyMap<string, string> {
	const slugs = new Map<string, string>();
	for (const project of snapshot.projects)
		slugs.set(project.projectId, safeProjectSlug(project, new Set(slugs.values())));
	const files = snapshot.projects.flatMap((project) => {
		const folder = `projects/${slugs.get(project.projectId)}`;
		return [
			[`${folder}/README.md`, readmeFile(project)],
			[`${folder}/specs.md`, specsFile(project)],
			[`${folder}/adrs.md`, adrsFile(project)],
			[`${folder}/tasks.md`, tasksFile(project, snapshot)],
		] as const;
	});
	return new Map([
		[".gitignore", "# Auto-generated read-only mirror of Pi Roam Work Hub. Do not commit.\n*\n"],
		["INDEX.md", indexFile(snapshot, slugs)],
		...files,
	]);
}
