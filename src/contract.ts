// What other plugins may name of the work hub: its app, the agents' tools kind with its switches, and its ids.

import { agentKind, agentTool, type Brand, type IdOf, str } from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { workHubPlugin } from "./plugin.ts";

/** The hub's screen (`minty.work-hub.app`), for the Pi's owners only. */
export const WorkHubApp = workHubPlugin.app("app");

export type ProjectId = Brand<string, "minty.work-hub.project">;
export const ProjectId = str<ProjectId>();

export type TaskId = Brand<string, "minty.work-hub.task">;
export const TaskId = str<TaskId>();

export type DevflowRunId = Brand<string, "minty.work-hub.devflow-run">;
export const DevflowRunId = str<DevflowRunId>();

/** One dispatch of a task to an execution provider, for good: the key of what the hub and the provider agree on. */
export type DispatchId = Brand<string, "minty.work-hub.dispatch">;
export const DispatchId = str<DispatchId>();

/** One thing an owner asked for: asking it twice does it once. */
export type OperationId = Brand<string, "minty.work-hub.operation">;
export const OperationId = str<OperationId>();

/** A provider's own name of a repository; never a path. */
export type RepoKey = Brand<string, "minty.work-hub.repo-key">;
export const RepoKey = str<RepoKey>();

/** The agents' tools, one switch each, in the order Settings shows them. */
export const WORK_HUB_SWITCHES = [
	"read",
	"write_knowledge",
	"write_diagram",
	"manage_tasks",
	"update_devflow",
	"handoff",
] as const;

/** The work hub's agent tools: Use gives a session's agents those switched on. */
export const WorkHubToolsKind = workHubPlugin.thing("tools", toolSwitches(WORK_HUB_SWITCHES, "Work Hub"));
export type WorkHubToolsId = IdOf<typeof WorkHubToolsKind>;

/** The tools' code mode namespace (`minty__work_hub__tools`) and their installed names. */
export const WORK_HUB_TOOLS = agentKind(WorkHubToolsKind.name);
export const READ_TOOL = agentTool(WorkHubToolsKind.name, "read");
export const WRITE_KNOWLEDGE_TOOL = agentTool(WorkHubToolsKind.name, "write_knowledge");
export const WRITE_DIAGRAM_TOOL = agentTool(WorkHubToolsKind.name, "write_diagram");
export const MANAGE_TASKS_TOOL = agentTool(WorkHubToolsKind.name, "manage_tasks");
export const UPDATE_DEVFLOW_TOOL = agentTool(WorkHubToolsKind.name, "update_devflow");
export const HANDOFF_TOOL = agentTool(WorkHubToolsKind.name, "handoff");
