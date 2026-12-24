// The hub's side for other plugins' server facets (`@minty1st/pi-roam-work-hub/contract/server`): the registry of who
// executes managed runs. The hub ships no provider; without one a managed run waits.
//
// What a provider keeps to: `operationId` names one request for good, so it answers `already_handled` to one it had
// before; `start` ends at the gate after the design; and `pollStatus` answers for a run by its `dispatchId`, also while
// the hub doesn't know the run's `externalRunId` yet, and null only for a dispatch that it never took.

import type { Context, PersonId } from "@earendil-works/pi-roam/v1";
import type { DevflowRunId, DispatchId, OperationId, ProjectId, RepoKey, TaskId } from "./contract.ts";
import type { PipelinePreset, StageKey } from "./own.ts";
import { workHubPlugin } from "./plugin.ts";

/** What every request says of its run: whose it is, and which attempt at which task. */
export interface ExecutionCorrelation {
	readonly dispatchId: DispatchId;
	readonly hubRunId: DevflowRunId;
	readonly attempt: number;
	readonly operationId: OperationId;
	readonly projectId: ProjectId;
	readonly taskId: TaskId;
	readonly briefId: string | null;
	readonly briefRevision: string | null;
	readonly ownerPersonId: PersonId;
	readonly repoKey: RepoKey | null;
	readonly baseBranch: string | null;
}

export interface ExecutionStartRequest extends ExecutionCorrelation {
	readonly taskTitle: string;
	readonly taskDescription: string;
	/** What the owner confirmed: what is to be done, and how far. */
	readonly goal: string;
	readonly preset: PipelinePreset;
	/** A run always stops at the gate after its design or plan. */
	readonly stopAfterDesign: true;
}

export interface ExecutionApproveRequest extends ExecutionCorrelation {
	readonly externalRunId: string;
	readonly stage: StageKey;
	readonly gateRevision: number;
	readonly decisionId: string;
	readonly note: string;
	/** What the owner approved, as the provider's last report marked it. */
	readonly artifactDigest: string | null;
}

/** Asks for another design; it is no leave to go on. */
export interface ExecutionRequestChangesRequest extends ExecutionCorrelation {
	readonly externalRunId: string;
	readonly stage: StageKey;
	readonly gateRevision: number;
	readonly decisionId: string;
	readonly note: string;
}

export interface ExecutionStopRequest extends ExecutionCorrelation {
	/** Null when the hub never learned whether the start went through. */
	readonly externalRunId: string | null;
	readonly reason: string;
}

export interface ExecutionPollRequest {
	readonly dispatchId: DispatchId;
	readonly hubRunId: DevflowRunId;
	readonly externalRunId: string | null;
	readonly ownerPersonId: PersonId;
	readonly repoKey: RepoKey | null;
}

export type ExecutionCommandResult =
	| { readonly kind: "accepted"; readonly externalRunId: string; readonly branch?: string }
	| { readonly kind: "already_handled"; readonly externalRunId: string }
	| { readonly kind: "rejected"; readonly reason: string; readonly retryable: boolean };

export type ExecutionPollPhase =
	| "queued"
	| "running"
	| "awaiting_approval"
	| "changes_requested"
	| "completed"
	| "stopped"
	| "failed";

export interface ExecutionPollSnapshot {
	readonly externalRunId: string;
	readonly phase: ExecutionPollPhase;
	readonly currentStage?: StageKey;
	readonly stageSummary?: string;
	readonly branch?: string;
	readonly prUrl?: string | null;
	readonly testsPassed?: number;
	readonly testsTotal?: number;
	readonly mustFixCount?: number;
	/** Marks what the gate is about: another one needs another decision. */
	readonly artifactDigest?: string;
	readonly message?: string;
}

export interface WorkHubExecutionProvider {
	readonly id: string;
	readonly displayName: string;
	start(request: ExecutionStartRequest, context: Context): Promise<ExecutionCommandResult>;
	approveDesign(request: ExecutionApproveRequest, context: Context): Promise<ExecutionCommandResult>;
	requestChanges(request: ExecutionRequestChangesRequest, context: Context): Promise<ExecutionCommandResult>;
	stop(request: ExecutionStopRequest, context: Context): Promise<ExecutionCommandResult>;
	pollStatus(request: ExecutionPollRequest, context: Context): Promise<ExecutionPollSnapshot | null>;
}

/** The providers by their `id`. Managed runs are dispatched while there is exactly one. */
export const WorkHubExecutionProviders = workHubPlugin.registry<
	WorkHubExecutionProvider,
	ReadonlyMap<string, WorkHubExecutionProvider>
>("execution-providers", { version: 1 });
