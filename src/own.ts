// What the hub's own facets share: the shapes of its data and the two objects on the server. `WorkHubRemote` is the
// owner's page; `WorkHubAgentRemote` a session's agents', which has no way to decide a gate. The shapes that are stored
// (`Spec`, `Adr`, `Diagram`, `DevflowStage`, `GateDecision`) carry no bounds, so a changed rule needs no migration; the
// methods' arguments do, and `domain.ts` checks what a schema can't say.

import {
	admin,
	arr,
	bool,
	first,
	int,
	invalid,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	type RequestId,
	Server,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { DevflowRunId, DispatchId, type OperationId, ProjectId, type RepoKey, TaskId } from "./contract.ts";
import { workHubPlugin } from "./plugin.ts";

/** How much the hub keeps: a page holds all of it as one value. */
export const LIMITS = {
	projects: 200,
	tasks: 500,
	devflows: 500,
	specs: 100,
	adrs: 100,
	nodes: 30,
	edges: 60,
	tags: 10,
	decisions: 50,
	title: 160,
	summary: 400,
	/** A stage's summary may be the plan itself. */
	stageSummary: 2000,
	text: 2000,
	background: 8000,
	url: 500,
	branch: 200,
	id: 128,
} as const;

export const PROJECT_STATUSES = ["active", "paused", "completed", "archived"] as const;
export const ADR_STATUSES = ["proposed", "accepted", "superseded", "deprecated"] as const;
export const NODE_KINDS = ["actor", "service", "store", "decision", "artifact"] as const;
export const TASK_COLUMNS = ["backlog", "in_progress", "review", "done"] as const;
export const TASK_PRIORITIES = ["low", "medium", "high", "urgent"] as const;
/** The stages a run stored before there were presets may hold. */
const STAGE_KEYS_V1 = ["design", "implement", "verify", "stage1", "stage2", "pr"] as const;
export const STAGE_KEYS = [
	"draft",
	"plan",
	"design",
	"implement",
	"verify",
	"review",
	"stage1",
	"stage2",
	"pr",
	"done",
] as const;
export const PIPELINE_PRESETS = ["simple", "standard", "two_stage"] as const;

export const ProjectStatus = oneOf(...PROJECT_STATUSES);
export type ProjectStatus = Static<typeof ProjectStatus>;
export const AdrStatus = oneOf(...ADR_STATUSES);
export type AdrStatus = Static<typeof AdrStatus>;
export const DiagramDirection = oneOf("lr", "tb");
export type DiagramDirection = Static<typeof DiagramDirection>;
export const NodeKind = oneOf(...NODE_KINDS);
export type NodeKind = Static<typeof NodeKind>;
export const TaskColumn = oneOf(...TASK_COLUMNS);
export type TaskColumn = Static<typeof TaskColumn>;
export const TaskPriority = oneOf(...TASK_PRIORITIES);
export type TaskPriority = Static<typeof TaskPriority>;
const StageKeyV1 = oneOf(...STAGE_KEYS_V1);
export const StageKey = oneOf(...STAGE_KEYS);
export type StageKey = Static<typeof StageKey>;
export const PipelinePreset = oneOf(...PIPELINE_PRESETS);
export type PipelinePreset = Static<typeof PipelinePreset>;
export const StageStatus = oneOf("pending", "active", "passed", "changes_requested");
export type StageStatus = Static<typeof StageStatus>;
export const GateStatus = oneOf("running", "awaiting_approval", "approved", "changes_requested", "completed");
export type GateStatus = Static<typeof GateStatus>;
export const GateAction = oneOf("approve", "request_changes");
export type GateAction = Static<typeof GateAction>;

/** How far the execution of a run is. `manual` is a run that no provider executes. */
export const EXECUTION_STATES = [
	"manual",
	"queued",
	"awaiting_provider",
	"dispatching",
	"running",
	"awaiting_approval",
	"changes_requested",
	"stopping",
	"stopped",
	"completed",
	"failed",
] as const;
export const ExecutionState = oneOf(...EXECUTION_STATES);
export type ExecutionState = Static<typeof ExecutionState>;

export const PrState = oneOf("open", "closed", "merged");
export type PrState = Static<typeof PrState>;
export const CiRollupStatus = oneOf("passing", "failing", "pending", "none", "unknown");
export type CiRollupStatus = Static<typeof CiRollupStatus>;
export const MergeConflictState = oneOf("clean", "conflicting", "unknown");
export type MergeConflictState = Static<typeof MergeConflictState>;
export const PrSyncStatus = oneOf("synced", "unavailable", "unauthenticated", "error");
export type PrSyncStatus = Static<typeof PrSyncStatus>;

/** What the host's `gh` last said of a run's pull request, or why it said nothing. */
export const PrSyncSnapshot = obj({
	status: PrSyncStatus,
	prState: opt(PrState),
	isDraft: opt(bool()),
	ciStatus: CiRollupStatus,
	checksPassed: int(),
	checksFailed: int(),
	checksPending: int(),
	checksTotal: int(),
	mergeConflict: MergeConflictState,
	headSha: opt(str()),
	checkedAtMs: int(),
	message: opt(str()),
});
export type PrSyncSnapshot = Static<typeof PrSyncSnapshot>;

/** The preset of a new run that names none. A run stored before there were presets is a `two_stage` one. */
export const DEFAULT_PIPELINE_PRESET: PipelinePreset = "standard";

/** Each preset's stages, in order. The approval of the last one completes a run. */
export const PRESET_STAGES: Readonly<Record<PipelinePreset, readonly [StageKey, ...StageKey[]]>> = {
	simple: ["draft", "review", "done"],
	standard: ["plan", "implement", "verify", "review", "pr"],
	two_stage: ["design", "implement", "verify", "stage1", "stage2", "pr"],
};

export const Spec = obj({ specId: str(), title: str(), detail: str() });
export type Spec = Static<typeof Spec>;

export const Adr = obj({
	adrId: str(),
	title: str(),
	status: AdrStatus,
	context: str(),
	decision: str(),
	rationale: str(),
	alternatives: str(),
	updatedAtMs: int(),
});
export type Adr = Static<typeof Adr>;

export const DiagramNode = obj({ id: str(), label: str(), subtitle: str(), kind: NodeKind });
export type DiagramNode = Static<typeof DiagramNode>;
export const DiagramEdge = obj({ id: str(), from: str(), to: str(), label: str() });
export type DiagramEdge = Static<typeof DiagramEdge>;
export const Diagram = obj({
	title: str(),
	direction: DiagramDirection,
	nodes: arr(DiagramNode),
	edges: arr(DiagramEdge),
});
export type Diagram = Static<typeof Diagram>;

const STAGE_FIELDS = { status: StageStatus, summary: str() };
/** A stage as version 1 of the runs' table stored it. */
export const DevflowStageV1 = obj({ stage: StageKeyV1, ...STAGE_FIELDS });
export const DevflowStage = obj({ stage: StageKey, ...STAGE_FIELDS });
export type DevflowStage = Static<typeof DevflowStage>;

const DECISION_FIELDS = {
	note: str(),
	/** Only an owner decides, so the actor has one value. */
	actor: lit("owner"),
	/** Whether it was approved although must-fix findings were left. */
	overrideMustFix: bool(),
	atMs: int(),
};
/** A decision as version 1 of the runs' table stored it. */
export const GateDecisionV1 = obj({ action: GateAction, stage: StageKeyV1, ...DECISION_FIELDS });
/** A decision as version 2 of the runs' table stored it. */
export const GateDecisionV2 = obj({ action: GateAction, stage: StageKey, ...DECISION_FIELDS });
/** One decision at a gate. The last four are a managed run's: what was decided on, by which click and by whom. */
export const GateDecision = obj({
	action: GateAction,
	stage: StageKey,
	...DECISION_FIELDS,
	gateRevision: opt(int()),
	operationId: opt(str()),
	decisionId: opt(str()),
	actorPersonId: opt(str()),
});
export type GateDecision = Static<typeof GateDecision>;

const Nullable = union([str(), nul()]);

export const Project = obj({
	projectId: ProjectId,
	/** The ID its brief came with, for good: one project at most has it. */
	briefId: Nullable,
	title: str(),
	summary: str(),
	background: str(),
	status: ProjectStatus,
	specs: arr(Spec),
	adrs: arr(Adr),
	diagram: Diagram,
	createdAtMs: int(),
	updatedAtMs: int(),
});
export type Project = Static<typeof Project>;

export const Task = obj({
	taskId: TaskId,
	projectId: ProjectId,
	title: str(),
	description: str(),
	column: TaskColumn,
	priority: TaskPriority,
	order: int(),
	sessionId: Nullable,
	startDate: Nullable,
	dueDate: Nullable,
	tags: arr(str()),
	createdAtMs: int(),
	updatedAtMs: int(),
});
export type Task = Static<typeof Task>;

export const DevflowRun = obj({
	runId: DevflowRunId,
	projectId: ProjectId,
	taskId: Nullable,
	sessionId: Nullable,
	title: str(),
	branch: str(),
	prUrl: Nullable,
	preset: PipelinePreset,
	currentStage: StageKey,
	gateStatus: GateStatus,
	testsPassed: int(),
	testsTotal: int(),
	mustFixCount: int(),
	stages: arr(DevflowStage),
	decisions: arr(GateDecision),
	createdAtMs: int(),
	updatedAtMs: int(),
	/** Whether an execution provider works on it, which an owner asked for. The rest is of such a run alone. */
	managed: bool(),
	/** How many managed runs its task had, with this one. */
	attempt: int(),
	/** Goes up with each gate and each decision, so a decision on an older one is refused. */
	gateRevision: int(),
	executionState: ExecutionState,
	dispatchId: Nullable,
	/** The provider's own name of it. */
	externalRunId: Nullable,
	approvedGoal: Nullable,
	repoKey: Nullable,
	baseBranch: Nullable,
	ownerPersonId: Nullable,
	/** What the gate is about, as the provider marks it. */
	artifactDigest: Nullable,
	lastError: Nullable,
	/** Any run's with a pull request. */
	prSync: union([PrSyncSnapshot, nul()]),
});
export type DevflowRun = Static<typeof DevflowRun>;

export const WorkHubSummary = obj({
	activeProjectsCount: int(),
	inProgressTasksCount: int(),
	pendingApprovalsCount: int(),
	mustFixRunsCount: int(),
});
export type WorkHubSummary = Static<typeof WorkHubSummary>;

/** What a request in Pi Roam's own inbox says of the gate it asks about. */
export const GateApprovalInput = obj({
	runId: DevflowRunId,
	projectId: ProjectId,
	projectTitle: str({ max: LIMITS.title }),
	runTitle: str({ max: LIMITS.title }),
	stage: StageKey,
	gateRevision: int({ min: 1 }),
	managed: bool(),
	mustFixCount: int({ min: 0 }),
	stageSummary: str({ max: LIMITS.stageSummary }),
	approvedGoal: union([str({ max: LIMITS.summary }), nul()]),
	branch: str({ max: LIMITS.branch }),
});
export type GateApprovalInput = Static<typeof GateApprovalInput>;

/** Why a gate's request has nothing left to ask. */
export const InboxCloseReason = oneOf("decided", "stopped", "completed", "superseded", "gone");
export type InboxCloseReason = Static<typeof InboxCloseReason>;

/** Who executes managed runs: nobody (`unconfigured`), one provider, or too many to choose from (`conflict`). */
export const ExecutionProviderStatus = obj({
	state: oneOf("connected", "unconfigured", "conflict"),
	providerId: Nullable,
	displayName: Nullable,
	providerCount: int(),
});
export type ExecutionProviderStatus = Static<typeof ExecutionProviderStatus>;

export const WorkHubSnapshot = obj({
	version: lit(1),
	projects: arr(Project),
	tasks: arr(Task),
	devflows: arr(DevflowRun),
	summary: WorkHubSummary,
	providerStatus: ExecutionProviderStatus,
});
export type WorkHubSnapshot = Static<typeof WorkHubSnapshot>;

export const Title = str({ min: 1, max: LIMITS.title });
const LongText = str({ max: LIMITS.text });
const LinkedSession = union([str({ min: 1, max: LIMITS.id }), nul()]);
export const DateText = union([str({ min: 10, max: 10 }), nul()]);
const PrUrl = union([str({ min: 1, max: LIMITS.url }), nul()]);
const Count = int({ min: 0, max: 1_000_000 });
/** The ID a brief came with from outside: 3 to 64 characters, its case kept. */
export const BRIEF_ID_PATTERN = "^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$";
export const BriefId = str({ min: 3, max: 64, pattern: BRIEF_ID_PATTERN });
const Tags = arr(str({ min: 1, max: 32 }), { max: LIMITS.tags });

export const ProjectDraft = obj({
	title: Title,
	summary: opt(str({ max: LIMITS.summary })),
	background: opt(str({ max: LIMITS.background })),
});
export type ProjectDraft = Static<typeof ProjectDraft>;

const PROJECT_FIELDS = {
	title: opt(Title),
	summary: opt(str({ max: LIMITS.summary })),
	background: opt(str({ max: LIMITS.background })),
	status: opt(ProjectStatus),
};
export const ProjectFields = obj(PROJECT_FIELDS);
export const ProjectChange = obj({ projectId: ProjectId, ...PROJECT_FIELDS });
export type ProjectChange = Static<typeof ProjectChange>;

/** A spec to add, or with its id to replace. */
export const SpecDraft = obj({ specId: opt(str({ min: 1, max: LIMITS.id })), title: Title, detail: opt(LongText) });
export type SpecDraft = Static<typeof SpecDraft>;

/** A decision record to add, or with its id to replace. */
export const AdrDraft = obj({
	adrId: opt(str({ min: 1, max: LIMITS.id })),
	title: Title,
	status: opt(AdrStatus),
	context: opt(LongText),
	decision: opt(LongText),
	rationale: opt(LongText),
	alternatives: opt(LongText),
});
export type AdrDraft = Static<typeof AdrDraft>;

const NodeId = str({ min: 1, max: 64 });
export const DiagramDraft = obj({
	title: str({ max: LIMITS.title }),
	direction: DiagramDirection,
	nodes: arr(obj({ id: NodeId, label: str({ min: 1, max: 80 }), subtitle: str({ max: 120 }), kind: NodeKind })),
	edges: arr(obj({ id: NodeId, from: NodeId, to: NodeId, label: str({ max: 80 }) })),
});

const TASK_FIELDS = {
	description: opt(LongText),
	column: opt(TaskColumn),
	priority: opt(TaskPriority),
	sessionId: opt(LinkedSession),
	startDate: opt(DateText),
	dueDate: opt(DateText),
	tags: opt(Tags),
};
export const TaskDraft = obj({ projectId: ProjectId, title: Title, ...TASK_FIELDS });
export type TaskDraft = Static<typeof TaskDraft>;
/** A task's change. `order` is its place among the tasks of its column, from 0. */
export const TaskChange = obj({
	taskId: TaskId,
	title: opt(Title),
	order: opt(int({ min: 0, max: LIMITS.tasks })),
	...TASK_FIELDS,
});
export type TaskChange = Static<typeof TaskChange>;

export const DevflowDraft = obj({
	projectId: ProjectId,
	title: Title,
	branch: opt(str({ max: LIMITS.branch })),
	taskId: opt(union([TaskId, nul()])),
	sessionId: opt(LinkedSession),
	prUrl: opt(PrUrl),
	/** Its stages (`PRESET_STAGES`); `DEFAULT_PIPELINE_PRESET` when left out. A run keeps its preset. */
	preset: opt(PipelinePreset),
});
export type DevflowDraft = Static<typeof DevflowDraft>;

/** A run's progress. The gate can be opened for approval or left running here, never decided. */
export const DevflowProgress = obj({
	runId: DevflowRunId,
	title: opt(Title),
	branch: opt(str({ max: LIMITS.branch })),
	sessionId: opt(LinkedSession),
	prUrl: opt(PrUrl),
	currentStage: opt(StageKey),
	stageSummary: opt(str({ max: LIMITS.stageSummary })),
	gateStatus: opt(oneOf("running", "awaiting_approval")),
	testsPassed: opt(Count),
	testsTotal: opt(Count),
	mustFixCount: opt(Count),
});
export type DevflowProgress = Static<typeof DevflowProgress>;

/** The page makes one per click, so the same click sent again does nothing more. */
export const OperationIdInput = str<OperationId>({
	min: 8,
	max: LIMITS.id,
	pattern: "^[A-Za-z0-9][A-Za-z0-9._-]{7,127}$",
});
export const RepoKeyInput = str<RepoKey>({ min: 1, max: 64, pattern: "^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$" });

export const StartManagedRunDraft = obj({
	taskId: TaskId,
	/** What the owner confirmed: what is to be done, and how far. */
	goal: str({ min: 1, max: LIMITS.summary }),
	preset: opt(PipelinePreset),
	repoKey: opt(union([RepoKeyInput, nul()])),
	baseBranch: opt(union([str({ min: 1, max: LIMITS.branch }), nul()])),
	operationId: OperationIdInput,
});
export type StartManagedRunDraft = Static<typeof StartManagedRunDraft>;

export const StartManagedRunAnswer = obj({
	runId: DevflowRunId,
	dispatchId: DispatchId,
	attempt: int(),
	executionState: ExecutionState,
	/** Whether this operation had started the run before. */
	deduplicated: bool(),
});
export type StartManagedRunAnswer = Static<typeof StartManagedRunAnswer>;

export const StopManagedRunDraft = obj({
	runId: DevflowRunId,
	reason: opt(str({ max: LIMITS.summary })),
	operationId: OperationIdInput,
});
export type StopManagedRunDraft = Static<typeof StopManagedRunDraft>;

export const SyncPrStatusDraft = obj({ runId: DevflowRunId });
export type SyncPrStatusDraft = Static<typeof SyncPrStatusDraft>;
export const SyncPrStatusAnswer = obj({ prSync: union([PrSyncSnapshot, nul()]) });
export type SyncPrStatusAnswer = Static<typeof SyncPrStatusAnswer>;

export const GateDecisionDraft = obj({
	runId: DevflowRunId,
	/** The stage the owner saw at the gate: a decision on another one is refused, so no click decides twice. */
	stage: StageKey,
	action: GateAction,
	note: str({ max: LIMITS.text }),
	overrideMustFix: opt(bool()),
	/** The gate the owner saw; a managed run's decision needs it. */
	gateRevision: opt(int({ min: 1, max: 1_000_000 })),
	operationId: opt(OperationIdInput),
});
export type GateDecisionDraft = Static<typeof GateDecisionDraft>;

/** What answers a request: the owner's decision, or the hub's word that the gate is over without one. */
export const GateApprovalAnswer = union([
	obj({
		kind: lit("decision"),
		action: GateAction,
		note: str({ max: LIMITS.text }),
		operationId: opt(OperationIdInput),
		overrideMustFix: opt(bool()),
	}),
	obj({ kind: lit("synced"), reason: InboxCloseReason }),
]);
export type GateApprovalAnswer = Static<typeof GateApprovalAnswer>;

/** A gate that waits, in the owner's inbox of Pi Roam. Its texts are the fallback of the page's (`requestForm`). */
export const GateApprovalRequest = workHubPlugin.request("gate-approval", {
	version: 1,
	input: GateApprovalInput,
	answer: GateApprovalAnswer,
	answeredBy: { atLeast: admin },
	resolve: first(),
	notice: false,
	lasts: 30 * 86_400_000,
	title: "Work Hub approval",
	describe: ({ projectTitle, runTitle, stage }) => `${projectTitle} · ${runTitle} (${stage})`,
	waiting: "Waiting for the owner to decide this pipeline gate",
	validateAnswer: ({ managed, mustFixCount }, answer) => {
		if (answer.kind === "synced") return;
		if (answer.action === "request_changes" && answer.note.trim() === "")
			throw invalid("args", "work-hub: requesting changes needs a reason");
		if (answer.action === "approve" && managed && mustFixCount > 0)
			throw invalid("args", "work-hub: must-fix findings block approval on managed runs");
	},
});

/** A request that is still open though its gate is over: an owner's page answers it with the reason. */
export const ClosingInboxRequest = obj({ requestId: str<RequestId>(), reason: InboxCloseReason });
export type ClosingInboxRequest = Static<typeof ClosingInboxRequest>;

export const HandoffDraft = obj({
	title: Title,
	/** The brief's own ID: a second project from the same brief is refused. */
	briefId: opt(BriefId),
	summary: opt(str({ max: LIMITS.summary })),
	background: opt(str({ max: LIMITS.background })),
	specs: arr(obj({ title: Title, detail: opt(LongText) }), { max: LIMITS.specs }),
	adrs: arr(obj({ title: Title, decision: opt(LongText) }), { max: LIMITS.adrs }),
	tasks: arr(obj({ title: Title, done: opt(bool()) }), { min: 1, max: 100 }),
	priority: opt(TaskPriority),
	dueDate: opt(DateText),
	sessionId: opt(LinkedSession),
	/** A pipeline run made with it, on this branch. */
	devflow: opt(obj({ branch: str({ max: LIMITS.branch }), preset: opt(PipelinePreset) })),
});
export type HandoffDraft = Static<typeof HandoffDraft>;

export const HandoffAnswer = obj({
	projectId: ProjectId,
	taskIds: arr(TaskId),
	runId: union([DevflowRunId, nul()]),
});
export type HandoffAnswer = Static<typeof HandoffAnswer>;

/** What the owner's page and a session's agents may both write. */
export const SHARED_METHODS = {
	updateProject: method(ProjectChange),
	putSpec: method(obj({ projectId: ProjectId, spec: SpecDraft }), obj({ specId: str() })),
	removeSpec: method(obj({ projectId: ProjectId, specId: str() })),
	putAdr: method(obj({ projectId: ProjectId, adr: AdrDraft }), obj({ adrId: str() })),
	removeAdr: method(obj({ projectId: ProjectId, adrId: str() })),
	setDiagram: method(obj({ projectId: ProjectId, diagram: DiagramDraft })),
	createTask: method(TaskDraft, obj({ taskId: TaskId })),
	updateTask: method(TaskChange),
	deleteTask: method(obj({ taskId: TaskId })),
	createDevflow: method(DevflowDraft, obj({ runId: DevflowRunId })),
	updateDevflow: method(DevflowProgress),
	intakeHandoff: method(HandoffDraft, HandoffAnswer),
};

/** The sample project, and whether this call made it: there is one at most. */
export const SampleProjectAnswer = obj({ projectId: ProjectId, created: bool() });
export type SampleProjectAnswer = Static<typeof SampleProjectAnswer>;

/** What only an owner may do. */
export const OWNER_METHODS = {
	createProject: method(ProjectDraft, obj({ projectId: ProjectId })),
	deleteProject: method(obj({ projectId: ProjectId })),
	deleteDevflow: method(obj({ runId: DevflowRunId })),
	decideGate: method(GateDecisionDraft),
	loadSampleProject: method(obj({}), SampleProjectAnswer),
	/** Hands a backlog task to the execution provider. Nothing else starts one: no move of a card does. */
	startManagedRun: method(StartManagedRunDraft, StartManagedRunAnswer),
	stopManagedRun: method(StopManagedRunDraft),
	/** Asks the server's `gh` how a run's pull request is now. */
	syncPrStatus: method(SyncPrStatusDraft, SyncPrStatusAnswer),
};

/** The whole hub for an owner's page, live; the server admits owners only (`admitOwner`). */
export const WorkHubRemote = workHubPlugin.remote("hub", {
	version: 5,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { snapshot: WorkHubSnapshot, closingInboxRequests: arr(ClosingInboxRequest) },
	methods: { ...SHARED_METHODS, ...OWNER_METHODS },
});

/** What an agent asks to read: everything in short, or one project (or run) whole. */
export const ReadQuery = obj({
	projectId: opt(ProjectId),
	runId: opt(DevflowRunId),
	column: opt(TaskColumn),
});
export type ReadQuery = Static<typeof ReadQuery>;

export const ReadAnswer = obj({
	projects: arr(obj({ projectId: ProjectId, title: str(), summary: str(), status: ProjectStatus })),
	/** The project asked for, whole; none when no project was. */
	project: union([Project, nul()]),
	tasks: arr(Task),
	devflows: arr(DevflowRun),
	summary: WorkHubSummary,
});
export type ReadAnswer = Static<typeof ReadAnswer>;

/** The hub for one session's agents: held by that session's worker, each call asking for Work on This device. */
export const WorkHubAgentRemote = workHubPlugin.remote("agent", {
	version: 4,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: { read: method(ReadQuery, ReadAnswer), ...SHARED_METHODS },
});
