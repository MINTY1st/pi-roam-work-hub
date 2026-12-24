// A hub's data for the tests that need no server: a project, its tasks and runs, and the hub of them.
import type { DevflowRunId, ProjectId, TaskId } from "../src/contract.ts";
import { firstStages, NOT_MANAGED, summaryOf } from "../src/domain/devflow-logic.ts";
import type { DevflowRun, Project, Task, WorkHubSnapshot } from "../src/own.ts";

export const PROJECT = "project-1" as ProjectId;
export const RUN = "run-1" as DevflowRunId;
export const task = (id: string) => id as TaskId;
const AT = Date.UTC(2026, 11, 1);

export function aProject(more: Partial<Project> = {}): Project {
	return {
		projectId: PROJECT,
		briefId: null,
		title: "Search revamp",
		summary: "Faster search",
		background: "People wait too long.",
		status: "active",
		specs: [],
		adrs: [],
		diagram: { title: "", direction: "lr", nodes: [], edges: [] },
		createdAtMs: AT,
		updatedAtMs: AT,
		...more,
	};
}

export function aTask(id: string, more: Partial<Task> = {}): Task {
	return {
		taskId: task(id),
		projectId: PROJECT,
		title: `Task ${id}`,
		description: "",
		column: "backlog",
		priority: "medium",
		order: 0,
		sessionId: null,
		startDate: null,
		dueDate: null,
		tags: [],
		createdAtMs: AT,
		updatedAtMs: AT,
		...more,
	};
}

export function aRun(more: Partial<DevflowRun> = {}): DevflowRun {
	return {
		runId: RUN,
		projectId: PROJECT,
		taskId: null,
		sessionId: null,
		title: "Index rebuild",
		branch: "devflow/index",
		prUrl: null,
		preset: "two_stage",
		currentStage: "design",
		gateStatus: "running",
		testsPassed: 0,
		testsTotal: 0,
		mustFixCount: 0,
		stages: firstStages("two_stage"),
		decisions: [],
		createdAtMs: AT,
		updatedAtMs: AT,
		...NOT_MANAGED,
		...more,
	};
}

type HubParts = Pick<WorkHubSnapshot, "projects" | "tasks" | "devflows" | "providerStatus">;
export const UNCONFIGURED = { state: "unconfigured", providerId: null, displayName: null, providerCount: 0 } as const;

export function aHub(more: Partial<HubParts> = {}): WorkHubSnapshot {
	const hub = { projects: [], tasks: [], devflows: [], providerStatus: UNCONFIGURED, ...more };
	return { version: 1, ...hub, summary: summaryOf(hub.projects, hub.tasks, hub.devflows) };
}
