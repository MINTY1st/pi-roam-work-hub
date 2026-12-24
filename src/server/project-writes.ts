// Every write of a project: its texts, specs, decision records and diagram. Each runs inside one transaction of the
// store's and refuses what the hub may not hold, which discards the transaction.

import { eq, invalid, query, type Tx, uuidv7 } from "@earendil-works/pi-roam/v1";
import type { ProjectId } from "../contract.ts";
import { isActiveManagedRun } from "../domain/devflow-logic.ts";
import { diagramProblem, isBriefId } from "../domain/domain.ts";
import {
	type Adr,
	type AdrDraft,
	type DevflowRun,
	type Diagram,
	LIMITS,
	type Project,
	type ProjectChange,
	type ProjectDraft,
	type Spec,
	type SpecDraft,
} from "../own.ts";
import {
	DevflowRunsTable,
	type ProjectRow,
	ProjectsTable,
	projectOf,
	projectRow,
	runOf,
	type Tables,
	TasksTable,
} from "./tables.ts";

/** One transaction of the store's, with the time all of its writes carry. */
export interface Write {
	readonly transaction: Tx;
	readonly tables: Tables;
	readonly atMs: number;
}

export function refuse(problem: string): never {
	throw invalid("args", `work-hub: ${problem}`);
}

/** Refuses once `problem` says something. */
export function assertGood(problem: string | undefined): void {
	if (problem !== undefined) refuse(problem);
}

/** Every row of a committed query, for the hub's bounded tables. */
export async function all<Row>(rows: AsyncIterable<Row>): Promise<Row[]> {
	const read: Row[] = [];
	for await (const row of rows) read.push(row);
	return read;
}

export function assertRoom(count: number, limit: number, what: string): void {
	if (count >= limit) refuse(`the hub holds at most ${limit} ${what}`);
}

/** Refuses what a run that a provider works on can't lose: itself, its task or its project. */
export function assertStopped(runs: readonly DevflowRun[]): void {
	if (runs.some(isActiveManagedRun)) refuse("a managed run is at work on it: stop that first");
}

export function titleOf(text: string): string {
	const title = text.trim();
	return title === "" ? refuse("a title can't be blank") : title;
}

export async function projectNamed({ transaction, tables }: Write, projectId: ProjectId): Promise<Project> {
	const row = await transaction.get(tables.projects, { projectId });
	return row === undefined ? refuse(`there is no project ${projectId}`) : projectOf(row);
}

const NO_DIAGRAM: Diagram = { title: "", direction: "lr", nodes: [], edges: [] };

/** A project that comes with its knowledge, as a brief's or the sample does. */
type WholeProject = ProjectDraft & Partial<Pick<Project, "projectId" | "briefId" | "specs" | "adrs" | "diagram">>;

const BRIEF_ID_RULE =
	"a brief's ID is 3 to 64 letters, digits, dots, hyphens or underscores, starting with a letter or digit";

/** Refuses a brief whose ID is none, or that a project came from already, and names that project. */
function assertNewBrief(briefId: string | null, projects: readonly ProjectRow[]): void {
	if (briefId === null) return;
	if (!isBriefId(briefId)) refuse(BRIEF_ID_RULE);
	const first = projects.find((project) => project.briefId === briefId);
	if (first !== undefined) refuse(`the brief ${briefId} already has the project ${first.projectId}`);
}

export async function createProject(write: Write, draft: WholeProject): Promise<{ projectId: ProjectId }> {
	const { transaction, tables, atMs } = write;
	const rows = await all(transaction.rows(tables.projects, query(ProjectsTable)));
	const { projectId = uuidv7() as ProjectId, briefId = null } = draft;
	assertNewBrief(briefId, rows);
	assertRoom(rows.length, LIMITS.projects, "projects");
	const project: Project = {
		projectId,
		briefId,
		title: titleOf(draft.title),
		summary: draft.summary ?? "",
		background: draft.background ?? "",
		status: "active",
		specs: draft.specs ?? [],
		adrs: draft.adrs ?? [],
		diagram: draft.diagram ?? NO_DIAGRAM,
		createdAtMs: atMs,
		updatedAtMs: atMs,
	};
	transaction.put(tables.projects, projectRow(project));
	return { projectId };
}

/** Writes `change` over a project, which must exist. */
async function changeProject(
	write: Write,
	projectId: ProjectId,
	change: (project: Project) => Partial<Project>,
): Promise<void> {
	const project = await projectNamed(write, projectId);
	const next: Project = { ...project, ...change(project), briefId: project.briefId, updatedAtMs: write.atMs };
	write.transaction.put(write.tables.projects, projectRow(next));
}

export async function updateProject(write: Write, { projectId, ...change }: ProjectChange): Promise<null> {
	const title = change.title === undefined ? {} : { title: titleOf(change.title) };
	await changeProject(write, projectId, () => ({ ...change, ...title }));
	return null;
}

/** Removes a project with its tasks and runs, in the same commit. */
export async function deleteProject(write: Write, projectId: ProjectId): Promise<null> {
	const { transaction, tables } = write;
	await projectNamed(write, projectId);
	const tasks = query(TasksTable).where((row) => eq(row.projectId, projectId));
	const runs = query(DevflowRunsTable).where((row) => eq(row.projectId, projectId));
	for await (const { taskId } of transaction.rows(tables.tasks, tasks)) transaction.delete(tables.tasks, { taskId });
	const own = (await all(transaction.rows(tables.runs, runs))).map(runOf);
	assertStopped(own);
	for (const { runId } of own) transaction.delete(tables.runs, { runId });
	transaction.delete(tables.projects, { projectId });
	return null;
}

/** `items` with `item` in the place of the one with its id, or at the end. */
function withItem<Item>(items: readonly Item[], item: Item, idOf: (item: Item) => string): Item[] {
	const index = items.findIndex((other) => idOf(other) === idOf(item));
	return index === -1 ? [...items, item] : items.with(index, item);
}

export function specOf(draft: SpecDraft, old?: Spec): Spec {
	return {
		specId: draft.specId ?? uuidv7(),
		title: titleOf(draft.title),
		detail: draft.detail ?? old?.detail ?? "",
	};
}

export async function putSpec(
	write: Write,
	{ projectId, spec }: { projectId: ProjectId; spec: SpecDraft },
): Promise<{ specId: string }> {
	const { specs } = await projectNamed(write, projectId);
	const old = specs.find(({ specId }) => specId === spec.specId);
	if (spec.specId !== undefined && old === undefined) refuse(`there is no spec ${spec.specId}`);
	if (old === undefined) assertRoom(specs.length, LIMITS.specs, "specs in a project");
	const kept = specOf(spec, old);
	await changeProject(write, projectId, () => ({ specs: withItem(specs, kept, ({ specId }) => specId) }));
	return { specId: kept.specId };
}

export async function removeSpec(
	write: Write,
	{ projectId, specId }: { projectId: ProjectId; specId: string },
): Promise<null> {
	await changeProject(write, projectId, ({ specs }) => ({ specs: specs.filter((spec) => spec.specId !== specId) }));
	return null;
}

const NEW_ADR = { status: "accepted", context: "", decision: "", rationale: "", alternatives: "" } as const;

export function adrOf({ adrId, title, ...fields }: AdrDraft, atMs: number, old?: Adr): Adr {
	return { ...NEW_ADR, ...old, ...fields, adrId: adrId ?? uuidv7(), title: titleOf(title), updatedAtMs: atMs };
}

export async function putAdr(
	write: Write,
	{ projectId, adr }: { projectId: ProjectId; adr: AdrDraft },
): Promise<{ adrId: string }> {
	const { adrs } = await projectNamed(write, projectId);
	const old = adrs.find(({ adrId }) => adrId === adr.adrId);
	if (adr.adrId !== undefined && old === undefined) refuse(`there is no decision record ${adr.adrId}`);
	if (old === undefined) assertRoom(adrs.length, LIMITS.adrs, "decision records in a project");
	const kept = adrOf(adr, write.atMs, old);
	await changeProject(write, projectId, () => ({ adrs: withItem(adrs, kept, ({ adrId }) => adrId) }));
	return { adrId: kept.adrId };
}

export async function removeAdr(
	write: Write,
	{ projectId, adrId }: { projectId: ProjectId; adrId: string },
): Promise<null> {
	await changeProject(write, projectId, ({ adrs }) => ({ adrs: adrs.filter((adr) => adr.adrId !== adrId) }));
	return null;
}

export async function setDiagram(
	write: Write,
	{ projectId, diagram }: { projectId: ProjectId; diagram: Diagram },
): Promise<null> {
	assertGood(diagramProblem(diagram));
	await changeProject(write, projectId, () => ({ diagram }));
	return null;
}
