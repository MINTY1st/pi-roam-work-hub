// The hub's rules for a value a schema can't say, and the brief of a project. All pure.

import { type Adr, BRIEF_ID_PATTERN, type Diagram, LIMITS, type Project, type Spec } from "../own.ts";

/** Whether `text` is an `https://` URL that is safe as a link: no other scheme, no blanks, no credentials. */
export function isHttpsUrl(text: string): boolean {
	if (text.length > LIMITS.url || !/^https:\/\/[^\s\\]+$/.test(text)) return false;
	const url = URL.parse(text);
	return url !== null && url.protocol === "https:" && url.username === "" && url.password === "";
}

/** Whether `text` is a day that exists, as `YYYY-MM-DD`. */
export function isIsoDate(text: string): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
	const time = Date.parse(`${text}T00:00:00Z`);
	return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === text;
}

/** Whether a start and a due day may stand together; either may be missing. */
export function isDateRange(startDate: string | null, dueDate: string | null): boolean {
	return startDate === null || dueDate === null || startDate <= dueDate;
}

/** Whether `text` may be a Pi Roam session's id. */
export function isSessionId(text: string): boolean {
	return /^[A-Za-z0-9_-]{1,128}$/.test(text);
}

const BRIEF_ID = new RegExp(BRIEF_ID_PATTERN);

/** Whether `text` may be a brief's ID. */
export function isBriefId(text: string): boolean {
	return BRIEF_ID.test(text);
}

function repeated(ids: readonly string[]): string | undefined {
	return ids.find((id, index) => ids.indexOf(id) !== index);
}

/** What is wrong with a diagram, for the person or agent who wrote it, or undefined. An edge may be a loop. */
export function diagramProblem({ nodes, edges }: Pick<Diagram, "nodes" | "edges">): string | undefined {
	if (nodes.length > LIMITS.nodes) return `a diagram holds at most ${LIMITS.nodes} nodes`;
	if (edges.length > LIMITS.edges) return `a diagram holds at most ${LIMITS.edges} edges`;
	const nodeIds = nodes.map(({ id }) => id);
	const badId = nodeIds.find((id) => !/^[A-Za-z0-9_-]{1,64}$/.test(id));
	if (badId !== undefined) return `a node id is 1 to 64 letters, digits, hyphens or underscores, not "${badId}"`;
	const node = repeated(nodeIds);
	if (node !== undefined) return `the diagram has the node "${node}" twice`;
	const edge = repeated(edges.map(({ id }) => id));
	if (edge !== undefined) return `the diagram has the edge "${edge}" twice`;
	const known = new Set(nodeIds);
	const missing = edges.flatMap(({ from, to }) => [from, to]).find((id) => !known.has(id));
	return missing === undefined ? undefined : `an edge names the node "${missing}", which the diagram does not have`;
}

/** `text` on one line, with what Markdown or HTML would read as structure escaped. */
export function markdownLine(text: string): string {
	return text
		.replace(/\s+/g, " ")
		.trim()
		.replace(/[\\`*_[\]<>#|]/g, "\\$&");
}

function specLine({ title, detail }: Spec): string {
	const text = markdownLine(detail);
	return `- **${markdownLine(title)}**${text === "" ? "" : `: ${text}`}`;
}

function adrLines(adr: Adr): string[] {
	const parts = [
		["Context", adr.context],
		["Decision", adr.decision],
		["Rationale", adr.rationale],
		["Alternatives", adr.alternatives],
	] as const;
	const written = parts.filter(([, text]) => text.trim() !== "");
	return [
		`### ${markdownLine(adr.title)} (${adr.status})`,
		"",
		...written.map(([name, text]) => `- ${name}: ${markdownLine(text)}`),
		...(written.length === 0 ? [] : [""]),
	];
}

/** A project as Markdown to paste elsewhere. The background stays as it was written: it is Markdown itself. */
export function projectBrief(
	project: Pick<Project, "title" | "summary" | "background" | "status" | "specs" | "adrs">,
): string {
	const { title, summary, background, status, specs, adrs } = project;
	const lines = [`# ${markdownLine(title)}`, "", `Status: ${status}`, ""];
	if (summary.trim() !== "") lines.push(markdownLine(summary), "");
	if (background.trim() !== "") lines.push("## Background", "", background.trim(), "");
	if (specs.length > 0) lines.push("## Specs", "", ...specs.map(specLine), "");
	if (adrs.length > 0) lines.push("## Decisions", "", ...adrs.flatMap(adrLines));
	return lines.join("\n");
}
