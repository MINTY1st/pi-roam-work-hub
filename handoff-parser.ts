// Reads a Duet's requirement notes into a project: what is under the headings people use for specs, tasks and
// decisions, and check lists anywhere. Whatever it does not place stays in the background, so nothing is lost. Pure.

import { LIMITS } from "./own.ts";

export interface ParsedHandoff {
	readonly background: string;
	readonly specs: readonly { readonly title: string; readonly detail: string }[];
	readonly tasks: readonly { readonly title: string; readonly done: boolean }[];
	readonly adrs: readonly { readonly title: string; readonly decision: string }[];
}

type Section = "specs" | "tasks" | "adrs";

const SECTIONS: readonly (readonly [Section, RegExp])[] = [
	["specs", /^(specs?|specifications?|requirements?|(確定)?仕様|要件)$/i],
	["tasks", /^(tasks?|action items?|to-?dos?|タスク|作業|やること)$/i],
	["adrs", /^(adrs?|decisions?|判断(ログ)?|決定(事項)?)$/i],
];

const HEADING = /^#{1,6}\s+(.+?)[\s:：#]*$/;
const CHECK = /^\s*[-*+]\s+\[([ xX])\]\s+(\S.*)$/;
const BULLET = /^\s*(?:[-*+]\s+|\d+[.)]\s+|・\s*)(\S.*)$/;
const FENCE = /^\s*(```|~~~)/;

function sectionOf(heading: string): Section | undefined {
	return SECTIONS.find(([, names]) => names.test(heading.trim()))?.[0];
}

/** `Title: detail` in two; a title that is too long is cut, and the whole line kept as its detail. */
function titled(text: string): { title: string; detail: string } {
	const line = text.trim();
	const [, title = line, detail = ""] = /^(.+?)(?::\s+|：\s*)(.+)$/.exec(line) ?? [];
	return title.length > LIMITS.title ? { title: line.slice(0, LIMITS.title), detail: line } : { title, detail };
}

class Handoff {
	readonly specs: { title: string; detail: string }[] = [];
	readonly tasks: { title: string; done: boolean }[] = [];
	readonly adrs: { title: string; decision: string }[] = [];
	readonly #background: string[] = [];
	#section: Section | undefined;
	#isFenced = false;

	get background(): string {
		return this.#background.join("\n").trim();
	}

	readLine(line: string): void {
		if (FENCE.test(line)) this.#isFenced = !this.#isFenced;
		if (this.#isFenced || !(this.#readHeading(line) || this.#readItem(line))) this.#background.push(line);
	}

	/** Whether the line is the heading of a section: that is not kept as text. */
	#readHeading(line: string): boolean {
		const heading = HEADING.exec(line)?.[1];
		if (heading === undefined) return false;
		this.#section = sectionOf(heading);
		return this.#section !== undefined;
	}

	#readItem(line: string): boolean {
		const [, mark, task] = CHECK.exec(line) ?? [];
		if (task !== undefined) {
			this.#addTask(task, mark !== " ");
			return true;
		}
		const text = BULLET.exec(line)?.[1];
		if (text === undefined || this.#section === undefined) return false;
		if (this.#section === "tasks") this.#addTask(text, false);
		else this.#addKnowledge(this.#section, text);
		return true;
	}

	#addTask(text: string, isDone: boolean): void {
		this.tasks.push({ title: text.trim().slice(0, LIMITS.title), done: isDone });
	}

	#addKnowledge(section: "specs" | "adrs", text: string): void {
		const { title, detail } = titled(text);
		if (section === "specs") this.specs.push({ title, detail });
		else this.adrs.push({ title, decision: detail });
	}
}

/** The first task of notes that name none: the first sentence of what they say. */
function firstTask({ background, specs, adrs }: Handoff): { title: string; done: boolean }[] {
	const line = background.split("\n").find((text) => /[^\s#`~]/.test(text)) ?? specs[0]?.title ?? adrs[0]?.title;
	if (line === undefined) return [];
	const text = line.replace(/^#{1,6}\s+/, "").trim();
	const sentence = /^.*?(?:[.!?](?=\s)|[。！？])/.exec(text)?.[0] ?? text;
	return [{ title: sentence.slice(0, LIMITS.title), done: false }];
}

/** The project a text of requirement notes describes. */
export function parseHandoff(text: string): ParsedHandoff {
	const handoff = new Handoff();
	for (const line of text.split(/\r?\n/)) handoff.readLine(line);
	const { background, specs, tasks, adrs } = handoff;
	return { background, specs, tasks: tasks.length === 0 ? firstTask(handoff) : tasks, adrs };
}
