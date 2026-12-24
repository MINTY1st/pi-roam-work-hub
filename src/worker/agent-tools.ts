// The agents' six tools, behind code mode in the namespace `minty__work_hub__tools`. Each call holds the session's
// `WorkHubAgentRemote`, so the server asks for Work on This device every time; no tool can decide a gate.

import {
	arr,
	bool,
	type Context,
	described,
	int,
	invalid,
	obj,
	opt,
	type SessionId,
	str,
} from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { answered, type CodeModeTool, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import {
	DevflowRunId,
	HANDOFF_TOOL,
	MANAGE_TASKS_TOOL,
	ProjectId,
	READ_TOOL,
	TaskId,
	UPDATE_DEVFLOW_TOOL,
	WRITE_DIAGRAM_TOOL,
	WRITE_KNOWLEDGE_TOOL,
} from "../contract.ts";
import { parseHandoff } from "../domain/handoff-parser.ts";
import {
	AdrDraft,
	BriefId,
	DateText,
	DevflowDraft,
	DevflowProgress,
	DiagramDraft,
	HandoffAnswer,
	LIMITS,
	PipelinePreset,
	ProjectFields,
	ReadAnswer,
	ReadQuery,
	SpecDraft,
	TaskChange,
	TaskDraft,
	TaskPriority,
	Title,
	WorkHubAgentRemote,
} from "../own.ts";

export const TOOLS_DESCRIPTION =
	"The owner's Work Hub: projects with specs, decision records and a diagram, a board, approval pipelines, brief intake.";

/** What every tool needs, on demand. Under code mode's 400 characters. */
export const TOOLS_INSTRUCTIONS =
	"Start with read({}) for the ids; read({ projectId }) gives one project whole. Dates are YYYY-MM-DD. " +
	"Pipeline presets: simple (draft, review, done), standard (plan, implement, verify, review, pr), two_stage (design, " +
	"implement, verify, stage1, stage2, pr). A gate is the owner's: report awaiting_approval and wait.";

/** The hub as one session's agents reach it, for the length of one call. */
type Hub = ReturnType<typeof hubOf>;
function hubOf(session: SessionId) {
	type Agent = Awaited<ReturnType<typeof open>>;
	const open = (scope: Parameters<Parameters<typeof chord>[0]>[0]) => scope.get(WorkHubAgentRemote, { session });
	return {
		session,
		call: <Answer>(use: (hub: Agent, scope: Parameters<typeof open>[0]) => Promise<Answer>, context: Context) =>
			chord(async (scope) => use(await open(scope), scope), context),
	};
}

export function workHubTools(session: SessionId): readonly CodeModeTool[] {
	const hub = hubOf(session);
	return [readTool(hub), knowledgeTool(hub), diagramTool(hub), tasksTool(hub), devflowTool(hub), handoffTool(hub)];
}

const LinkSession = opt(described(bool(), "Link this session, so the owner can open it from the hub."));

function readTool(hub: Hub) {
	return defineTool({
		name: READ_TOOL,
		description:
			"Reads the Work Hub: every project in short, its tasks, pipeline runs and counts. `projectId` narrows it to one " +
			"project and gives it whole (`project`: background, specs, adrs, diagram); `runId` and `column` narrow runs and " +
			"tasks. Return only what you need from it.",
		parameters: ReadQuery,
		structuredOutputSchema: ReadAnswer,
		replay: "safe",
		execute: async (asked, _api, context) =>
			answered(await hub.call((agent, scope) => agent.read(asked, scope), context)),
	});
}

const Ids = arr(str({ min: 1, max: LIMITS.id }), { max: 100 });

function knowledgeTool(hub: Hub) {
	return defineTool({
		name: WRITE_KNOWLEDGE_TOOL,
		description:
			"Writes a project's knowledge: `project` changes its title, summary, background or status; `specs` and `adrs` " +
			"are added, or replaced when they carry their id; `removeSpecs` and `removeAdrs` take ids. Applied in that " +
			"order; one refused leaves those before it written. Answers the ids of the specs and adrs written.",
		parameters: obj({
			projectId: ProjectId,
			project: opt(ProjectFields),
			specs: opt(arr(SpecDraft, { max: LIMITS.specs })),
			adrs: opt(arr(AdrDraft, { max: LIMITS.adrs })),
			removeSpecs: opt(Ids),
			removeAdrs: opt(Ids),
		}),
		structuredOutputSchema: obj({ specIds: arr(str()), adrIds: arr(str()) }),
		execute: async (
			{ projectId, project, specs = [], adrs = [], removeSpecs = [], removeAdrs = [] },
			_api,
			context,
		) =>
			answered(
				await hub.call(async (agent, scope) => {
					const specIds: string[] = [];
					const adrIds: string[] = [];
					if (project !== undefined) await agent.updateProject({ projectId, ...project }, scope);
					for (const spec of specs) specIds.push((await agent.putSpec({ projectId, spec }, scope)).specId);
					for (const adr of adrs) adrIds.push((await agent.putAdr({ projectId, adr }, scope)).adrId);
					for (const specId of removeSpecs) await agent.removeSpec({ projectId, specId }, scope);
					for (const adrId of removeAdrs) await agent.removeAdr({ projectId, adrId }, scope);
					return { specIds, adrIds };
				}, context),
			),
	});
}

function diagramTool(hub: Hub) {
	return defineTool({
		name: WRITE_DIAGRAM_TOOL,
		description:
			"Replaces a project's diagram with `diagram`: nodes and the edges between them by node id. It is kept " +
			"for who reads it; no view draws it. `direction` is lr (left to right) or tb (top to bottom). An edge to no node and a repeated id are refused.",
		parameters: obj({ projectId: ProjectId, diagram: DiagramDraft }),
		structuredOutputSchema: obj({ nodes: int(), edges: int() }),
		execute: async ({ projectId, diagram }, _api, context) => {
			await hub.call((agent, scope) => agent.setDiagram({ projectId, diagram }, scope), context);
			return answered({ nodes: diagram.nodes.length, edges: diagram.edges.length });
		},
	});
}

function tasksTool(hub: Hub) {
	return defineTool({
		name: MANAGE_TASKS_TOOL,
		description:
			"Changes the board: `create` adds tasks, `update` changes tasks by id (`column` moves one; `order` is its place " +
			"there from 0), `remove` deletes by id. Applied in that order; one refused leaves those before it written. " +
			"Answers the ids of the tasks created.",
		parameters: obj({
			create: opt(arr(TaskDraft, { max: 100 })),
			update: opt(arr(TaskChange, { max: 100 })),
			remove: opt(arr(TaskId, { max: 100 })),
			linkCurrentSession: LinkSession,
		}),
		structuredOutputSchema: obj({ taskIds: arr(TaskId) }),
		execute: async ({ create = [], update = [], remove = [], linkCurrentSession }, _api, context) => {
			const link = linkOf(hub, linkCurrentSession);
			const taskIds = await hub.call(async (agent, scope) => {
				const made: TaskId[] = [];
				for (const task of create) made.push((await agent.createTask({ ...task, ...link }, scope)).taskId);
				for (const change of update) await agent.updateTask({ ...change, ...link }, scope);
				for (const taskId of remove) await agent.deleteTask({ taskId }, scope);
				return made;
			}, context);
			return answered({ taskIds });
		},
	});
}

const linkOf = ({ session }: Hub, isLinked: boolean | undefined) => (isLinked === true ? { sessionId: session } : {});

function devflowTool(hub: Hub) {
	return defineTool({
		name: UPDATE_DEVFLOW_TOOL,
		description:
			"Reports a pipeline run: `create` starts one at the first stage of its `preset` (simple, standard or two_stage; " +
			"standard when left out), or `update` reports on one by runId (currentStage of its preset, stageSummary " +
			"of up to 2,000 characters: for a plan or design, write the plan itself; test and must-fix counts, PR link, gateStatus running or awaiting_approval). Give one of the two. " +
			"Only the owner approves, requests changes or completes; a stage moves on after that.",
		parameters: obj({ create: opt(DevflowDraft), update: opt(DevflowProgress), linkCurrentSession: LinkSession }),
		structuredOutputSchema: obj({ runId: DevflowRunId }),
		execute: async ({ create, update, linkCurrentSession }, _api, context) => {
			const link = linkOf(hub, linkCurrentSession);
			if (create !== undefined && update === undefined)
				return answered(
					await hub.call((agent, scope) => agent.createDevflow({ ...create, ...link }, scope), context),
				);
			if (update === undefined || create !== undefined)
				throw invalid("args", "work-hub: give either create or update");
			await hub.call((agent, scope) => agent.updateDevflow({ ...update, ...link }, scope), context);
			return answered({ runId: update.runId });
		},
	});
}

/** The run a brief asks for, by a branch or a preset; without either, none. */
const pipelineOf = (branch: string | undefined, preset: PipelinePreset | undefined) =>
	branch === undefined && preset === undefined ? {} : { devflow: { branch: branch ?? "", preset } };

function handoffTool(hub: Hub) {
	return defineTool({
		name: HANDOFF_TOOL,
		description:
			"Starts a project from a brief in Markdown (notes, minutes, a brainstorm): list items under a Specs, Tasks or Decisions heading and " +
			"check boxes anywhere become its specs, tasks and decision records, the rest its background. All of it is " +
			"written, or nothing. `pipelinePreset` (simple, standard or two_stage) or `devflowBranch`, its branch, starts a " +
			"pipeline run too. Pass `briefId` when the brief has an ID; if it is refused as a duplicate, read the project it " +
			"names instead of creating another.",
		parameters: obj({
			title: Title,
			briefId: opt(BriefId),
			summary: opt(str({ max: LIMITS.summary })),
			requirements: str({ max: LIMITS.background }),
			priority: opt(TaskPriority),
			dueDate: opt(DateText),
			devflowBranch: opt(str({ max: LIMITS.branch })),
			pipelinePreset: opt(PipelinePreset),
			linkCurrentSession: LinkSession,
		}),
		structuredOutputSchema: HandoffAnswer,
		execute: async (
			{ requirements, devflowBranch, pipelinePreset, linkCurrentSession, ...fields },
			_api,
			context,
		) => {
			const { background, specs, tasks, adrs } = parseHandoff(requirements);
			const draft = {
				...fields,
				...linkOf(hub, linkCurrentSession),
				...pipelineOf(devflowBranch, pipelinePreset),
				background,
				specs: [...specs],
				tasks: [...tasks],
				adrs: [...adrs],
			};
			return answered(await hub.call((agent, scope) => agent.intakeHandoff(draft, scope), context));
		},
	});
}
