// What the hub shows beside a session's chat: what of it belongs to the session, and where each view starts. All pure.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { DevflowRunId, ProjectId, TaskId } from "../contract.ts";
import type { Task, TaskColumn, WorkHubSnapshot } from "../own.ts";

export const SIDE_PANE_TABS = ["board", "projects", "gates"] as const;
export type SidePaneTab = (typeof SIDE_PANE_TABS)[number];
export const SIDE_PANE_SCOPES = ["session", "all"] as const;
export type SidePaneScope = (typeof SIDE_PANE_SCOPES)[number];

type Items = Pick<WorkHubSnapshot, "projects" | "tasks" | "devflows">;

/** What of the hub belongs to a session: its tasks, their runs and its own, and the projects of both. */
export interface SessionLinks {
	readonly hasLinked: boolean;
	readonly projectIds: ReadonlySet<ProjectId>;
	readonly taskIds: ReadonlySet<TaskId>;
	readonly runIds: ReadonlySet<DevflowRunId>;
	/** The runs at their gate in the session's projects. */
	readonly linkedApprovalsCount: number;
	/** The session's tasks and runs. */
	readonly totalLinkedCount: number;
}

export function sessionLinksOf({ tasks, devflows }: Items, session: SessionId): SessionLinks {
	const ownTasks = tasks.filter(({ sessionId }) => sessionId === session);
	const taskIds = new Set(ownTasks.map(({ taskId }) => taskId));
	const ownRuns = devflows.filter(
		({ sessionId, taskId }) => sessionId === session || (taskId !== null && taskIds.has(taskId as TaskId)),
	);
	const projectIds = new Set([...ownTasks, ...ownRuns].map(({ projectId }) => projectId));
	const waiting = devflows.filter(
		({ projectId, gateStatus }) => projectIds.has(projectId) && gateStatus === "awaiting_approval",
	);
	const totalLinkedCount = ownTasks.length + ownRuns.length;
	return {
		hasLinked: totalLinkedCount > 0,
		projectIds,
		taskIds,
		runIds: new Set(ownRuns.map(({ runId }) => runId)),
		linkedApprovalsCount: waiting.length,
		totalLinkedCount,
	};
}

/** What the pane shows in `scope`: all, or the session's projects with its own tasks first. */
export function filterForSidePane(items: Items, { projectIds, taskIds }: SessionLinks, scope: SidePaneScope): Items {
	if (scope === "all") return items;
	const isLinked = ({ projectId }: { readonly projectId: ProjectId }) => projectIds.has(projectId);
	const tasks = items.tasks.filter(isLinked);
	const isOwn = ({ taskId }: Task) => taskIds.has(taskId);
	return {
		projects: items.projects.filter(isLinked),
		tasks: [...tasks.filter(isOwn), ...tasks.filter((task) => !isOwn(task))],
		devflows: items.devflows.filter(isLinked),
	};
}

/** What was chosen, or first the session's items where it has any. */
export function effectiveScopeOf(scope: SidePaneScope | undefined, hasLinked: boolean): SidePaneScope {
	return scope ?? (hasLinked ? "session" : "all");
}

const BY_INTEREST = ["in_progress", "review", "backlog", "done"] as const satisfies readonly TaskColumn[];

/** The column to open: the first with a task, those under way before the others. */
export function initialSideColumn(tasks: readonly Pick<Task, "column">[]): TaskColumn {
	return BY_INTEREST.find((column) => tasks.some((task) => task.column === column)) ?? "in_progress";
}

type FullRoute =
	| { readonly view: "board" }
	| { readonly view: "projects" }
	| { readonly view: "project"; readonly projectId: ProjectId; readonly tab: "knowledge" }
	| { readonly view: "devflow"; readonly runId: null };

/** Where the full hub shows what the pane does; `projectId` is the one project it is about, if any. */
export function fullRouteForSideTab(tab: SidePaneTab, projectId?: ProjectId): FullRoute {
	if (tab === "board") return { view: "board" };
	if (tab === "gates") return { view: "devflow", runId: null };
	return projectId === undefined ? { view: "projects" } : { view: "project", projectId, tab: "knowledge" };
}
