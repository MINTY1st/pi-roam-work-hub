// How the board tells projects and their tasks apart: colours, keys, lanes and progress. All pure.

import type { ProjectId, TaskId } from "../contract.ts";
import { PROJECT_STATUSES, type Project, type Task } from "../own.ts";

const PROJECT_TONES = [1, 2, 3, 4, 5, 6] as const;
export type ProjectTone = (typeof PROJECT_TONES)[number];

/** The project's colour, one of six: always the same for the same project. */
export function projectTone(projectId: ProjectId): ProjectTone {
	const hash = [...projectId].reduce((sum, letter) => (sum * 31 + (letter.codePointAt(0) ?? 0)) >>> 0, 0);
	return PROJECT_TONES[hash % PROJECT_TONES.length] ?? 1;
}

type KeyedTask = Pick<Task, "taskId" | "projectId" | "createdAtMs">;
type KeyedProject = Pick<Project, "projectId" | "briefId">;

/** How much of a brief's ID a key shows. */
const KEY_LENGTH = 8;

function byAge(left: KeyedTask, right: KeyedTask): number {
	if (left.createdAtMs !== right.createdAtMs) return left.createdAtMs - right.createdAtMs;
	return left.taskId < right.taskId ? -1 : 1;
}

/** A short key for each task: its project's brief ID and its number there, which no move or filter changes. */
export function issueKeysOf(
	tasks: readonly KeyedTask[],
	projects: readonly KeyedProject[],
): ReadonlyMap<TaskId, string> {
	const briefIds = new Map(projects.map(({ projectId, briefId }) => [projectId, briefId]));
	const keyed = [...Map.groupBy(tasks, ({ projectId }) => projectId)].flatMap(([projectId, own]) => {
		const briefId = briefIds.get(projectId) ?? null;
		const prefix = briefId === null ? "TASK-" : `${briefId.slice(0, KEY_LENGTH)} #`;
		return own.toSorted(byAge).map(({ taskId }, index) => [taskId, `${prefix}${index + 1}`] as const);
	});
	return new Map(keyed);
}

/** The projects, those under way first. */
export function projectsByStatus(projects: readonly Project[]): Project[] {
	return PROJECT_STATUSES.flatMap((status) => projects.filter((project) => project.status === status));
}

export type ProjectSwimlane = { readonly project: Project; readonly tasks: readonly Task[] };

/** The tasks by project, those under way first, each lane in the board's order; no lane for a project without any. */
export function groupTasksByProject(tasks: readonly Task[], projects: readonly Project[]): ProjectSwimlane[] {
	const byProject = Map.groupBy(tasks, ({ projectId }) => projectId);
	return projectsByStatus(projects).flatMap((project) => {
		const own = byProject.get(project.projectId);
		return own === undefined ? [] : [{ project, tasks: own.toSorted((left, right) => left.order - right.order) }];
	});
}
