// The hub's store: its tables as one live snapshot, and every write in a transaction of its own. Server code of this
// plugin only: it checks no caller (`server.ts` admits them, and names the owner who asks), but every value.

import {
	arr,
	type FacetHost,
	method,
	obj,
	type PersonId,
	type PiRoamPrincipal,
	query,
	type StoreSelf,
	str,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import { summaryOf } from "../domain/devflow-logic.ts";
import { providerStatusOf } from "../domain/execution-logic.ts";
import {
	ClosingInboxRequest,
	GateDecisionDraft,
	LIMITS,
	OWNER_METHODS,
	SHARED_METHODS,
	StartManagedRunAnswer,
	StartManagedRunDraft,
	StopManagedRunDraft,
	WorkHubSnapshot,
} from "../own.ts";
import { workHubPlugin } from "../plugin.ts";
import { createDevflow, deleteDevflow, intakeHandoff, updateDevflow } from "./devflow-writes.ts";
import { ExecutionDispatcher, type Pace } from "./execution-dispatcher.ts";
import { InboxBridge } from "./inbox-bridge.ts";
import { assertAgentMay, decideRunGate, startManagedRun, stopManagedRun } from "./managed-writes.ts";
import { keepMirror } from "./mirror-keeper.ts";
import { prSyncOf } from "./pr-sync-job.ts";
import {
	createProject,
	deleteProject,
	putAdr,
	putSpec,
	removeAdr,
	removeSpec,
	setDiagram,
	updateProject,
	type Write,
} from "./project-writes.ts";
import { loadSampleProject } from "./sample-project.ts";
import {
	DevflowRunsTable,
	openTables,
	ProjectsTable,
	projectOf,
	type RunRow,
	runOf,
	type Tables,
	TasksTable,
	taskOf,
} from "./tables.ts";
import { createTask, deleteTask, updateTask } from "./task-writes.ts";

const personId = str<PersonId>();
const { updateTask: changeOfTask, deleteTask: removalOfTask, updateDevflow: progressOfRun } = SHARED_METHODS;

export const WorkHubStore = workHubPlugin.local("store", {
	version: 5,
	params: {},
	members: {
		snapshot: WorkHubSnapshot,
		closingInboxRequests: arr(ClosingInboxRequest),
		...SHARED_METHODS,
		...OWNER_METHODS,
		startManagedRun: method(obj({ personId, draft: StartManagedRunDraft }), StartManagedRunAnswer),
		stopManagedRun: method(obj({ personId, draft: StopManagedRunDraft })),
		decideGate: method(obj({ personId, draft: GateDecisionDraft })),
		/** The same writes as an agent asks for them: refused where a managed run is at work. */
		updateTaskAsAgent: changeOfTask,
		deleteTaskAsAgent: removalOfTask,
		updateDevflowAsAgent: progressOfRun,
	},
});

/** `write` for an agent, in the transaction that looks whether it may. */
const asAgent =
	<Request extends Parameters<typeof assertAgentMay>[1], Answer>(
		write: (write: Write, request: Request) => Promise<Answer>,
	) =>
	async (into: Write, request: Request): Promise<Answer> => {
		await assertAgentMay(into, request);
		return write(into, request);
	};

/** The tables, and who executes managed runs, as the pages see them. */
const snapshotOf = (
	self: StoreSelf<PiRoamPrincipal>,
	tables: Tables,
	runs: Watchable<readonly RunRow[]>,
	providers: ExecutionDispatcher["providers"],
) =>
	self.derive(
		[
			self.query(tables.projects, query(ProjectsTable), LIMITS.projects),
			self.query(tables.tasks, query(TasksTable), LIMITS.tasks),
			runs,
			providers,
		],
		([projectRows, taskRows, runRows, contributed]) => {
			const projects = projectRows.map(projectOf);
			const tasks = taskRows.map(taskOf);
			const devflows = runRows.map(runOf);
			const summary = summaryOf(projects, tasks, devflows);
			const providerStatus = providerStatusOf([...contributed.values()]);
			return { version: 1 as const, projects, tasks, devflows, summary, providerStatus };
		},
	);

export function serveStore(host: FacetHost<PiRoamPrincipal>, pace: Pace = {}): void {
	host.serve(WorkHubStore, (_params, self) => {
		const tables = openTables(self);
		const dispatcher = new ExecutionDispatcher(self, tables, pace);
		/** A method that is one transaction: `write` throws to refuse, and nothing of it is kept. */
		const inTransaction =
			<Request, Answer>(write: (write: Write, request: Request) => Promise<Answer>) =>
			(request: Request, context: Parameters<typeof self.tx>[1]): Promise<Answer> =>
				self.tx((transaction) => write({ transaction, tables, atMs: Date.now() }, request), context);
		/** One that may leave something for the provider. */
		const andDispatch =
			<Request, Answer>(write: (write: Write, request: Request) => Promise<Answer>) =>
			async (request: Request, context: Parameters<typeof self.tx>[1]): Promise<Answer> => {
				const answer = await inTransaction(write)(request, context);
				dispatcher.wake();
				return answer;
			};
		const runs = self.query(tables.runs, query(DevflowRunsTable), LIMITS.devflows);
		const snapshot = snapshotOf(self, tables, runs, dispatcher.providers);
		keepMirror(self, snapshot);
		return {
			snapshot,
			closingInboxRequests: new InboxBridge(self, tables, runs, () => dispatcher.wake()).closing,
			createProject: inTransaction(createProject),
			updateProject: inTransaction(updateProject),
			deleteProject: inTransaction((write, { projectId }) => deleteProject(write, projectId)),
			putSpec: inTransaction(putSpec),
			removeSpec: inTransaction(removeSpec),
			putAdr: inTransaction(putAdr),
			removeAdr: inTransaction(removeAdr),
			setDiagram: inTransaction(setDiagram),
			createTask: inTransaction(createTask),
			updateTask: inTransaction(updateTask),
			updateTaskAsAgent: inTransaction(asAgent(updateTask)),
			deleteTask: inTransaction(deleteTask),
			deleteTaskAsAgent: inTransaction(asAgent(deleteTask)),
			createDevflow: inTransaction(createDevflow),
			updateDevflow: inTransaction(updateDevflow),
			updateDevflowAsAgent: inTransaction(asAgent(updateDevflow)),
			deleteDevflow: inTransaction((write, { runId }) => deleteDevflow(write, runId)),
			intakeHandoff: inTransaction(intakeHandoff),
			loadSampleProject: inTransaction(loadSampleProject),
			startManagedRun: andDispatch((write, asked) => startManagedRun(write, asked, dispatcher.isUnconfigured)),
			stopManagedRun: andDispatch(stopManagedRun),
			decideGate: andDispatch(decideRunGate),
			syncPrStatus: prSyncOf(self, tables, runs),
		};
	});
}
