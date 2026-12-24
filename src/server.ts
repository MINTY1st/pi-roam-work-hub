// The hub on the server: its store, the owner's object (`WorkHubRemote`), a session's agents' (`WorkHubAgentRemote`)
// and the switches of their tools. The agents' object asks at each call whether they hold Work on This device, and has
// no way to decide a gate, or to start or stop a managed run: neither is in its contract.

import {
	allow,
	type Ctx,
	constant,
	defineFacet,
	deny,
	type FacetHost,
	forbidden,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { admitOwner, serveRequestTypes } from "@earendil-works/pi-roam/v1/server";
import { agentsHoldWork } from "@earendil-works/pi-roam/v1/server/control";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { WORK_HUB_SWITCHES, WorkHubToolsKind } from "./contract.ts";
import {
	GateApprovalRequest,
	type ReadAnswer,
	type ReadQuery,
	WorkHubAgentRemote,
	WorkHubRemote,
	type WorkHubSnapshot,
} from "./own.ts";
import { workHubPlugin } from "./plugin.ts";
import { serveProviders } from "./server/execution-dispatcher.ts";
import { serveStatusCommand } from "./server/status-command.ts";
import { serveStore, WorkHubStore } from "./server/store.ts";

/** The tools' switches, a value per tools thing. */
const WorkHubSwitches = workHubPlugin.thingValue(WorkHubToolsKind, "switches", switchesValue(WORK_HUB_SWITCHES));

type ServerContext = Ctx<PiRoamPrincipal>;

const checkedBy =
	(check: (context: ServerContext) => Promise<void>) =>
	<Request, Answer>(write: (request: Request, context: ServerContext) => Promise<Answer>) =>
	async (request: Request, context: ServerContext): Promise<Answer> => {
		await check(context);
		return write(request, context);
	};

/** What the owner's page and the agents write alike, each after `check` let the call through. */
function sharedWrites(store: Reference<typeof WorkHubStore>, check: (context: ServerContext) => Promise<void>) {
	const checked = checkedBy(check);
	return {
		updateProject: checked(store.updateProject),
		putSpec: checked(store.putSpec),
		removeSpec: checked(store.removeSpec),
		putAdr: checked(store.putAdr),
		removeAdr: checked(store.removeAdr),
		setDiagram: checked(store.setDiagram),
		createTask: checked(store.createTask),
		createDevflow: checked(store.createDevflow),
		intakeHandoff: checked(store.intakeHandoff),
	};
}

/** The part of the hub an agent asked for: the projects in short, one of them whole when named. */
function readHub(snapshot: WorkHubSnapshot, { projectId, runId, column }: ReadQuery): ReadAnswer {
	const isAsked = (id: string) => projectId === undefined || id === projectId;
	const projects = snapshot.projects.filter((project) => isAsked(project.projectId));
	return {
		projects: projects.map(({ projectId: id, title, summary, status }) => ({
			projectId: id,
			title,
			summary,
			status,
		})),
		project: projectId === undefined ? null : (projects[0] ?? null),
		tasks: snapshot.tasks.filter(
			(task) => isAsked(task.projectId) && (column === undefined || task.column === column),
		),
		devflows: snapshot.devflows.filter(
			(run) => isAsked(run.projectId) && (runId === undefined || run.runId === runId),
		),
		summary: snapshot.summary,
	};
}

async function assertHoldsWork(session: SessionId, context: ServerContext): Promise<void> {
	if (!(await agentsHoldWork(session, context)))
		throw forbidden("work-hub: this session's agents need Work on This device");
}

/** The hub as a session's agents have it. */
function serveAgents(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		WorkHubAgentRemote,
		({ session }, _principal, _admitted, self) => {
			const store = self.get(WorkHubStore, {});
			const check = (context: ServerContext) => assertHoldsWork(session, context);
			return {
				read: async (asked, context) => {
					await check(context);
					return readHub(store.snapshot.value, asked);
				},
				...sharedWrites(store, check),
				updateTask: checkedBy(check)(store.updateTaskAsAgent),
				deleteTask: checkedBy(check)(store.deleteTaskAsAgent),
				updateDevflow: checkedBy(check)(store.updateDevflowAsAgent),
			};
		},
		{
			admit: ({ session }, principal) =>
				constant(
					principal.kind === "worker" && principal.session === session
						? allow({})
						: deny("work-hub: this session's agents only"),
				),
		},
	);
}

export default defineFacet((host, facet) => {
	serveRequestTypes(facet, [GateApprovalRequest]);
	serveProviders(host);
	serveStore(host);
	serveStatusCommand(host);
	serveToolSwitches(host, WorkHubToolsKind, WORK_HUB_SWITCHES, WorkHubSwitches);
	host.serve(
		WorkHubRemote,
		(_params, principal, _admitted, self) => {
			if (principal.kind !== "person") throw forbidden("work-hub: an owner's page only");
			const { person: personId } = principal;
			const store = self.get(WorkHubStore, {});
			return {
				snapshot: self.derive([store.snapshot], ([snapshot]) => snapshot),
				closingInboxRequests: self.derive([store.closingInboxRequests], ([closing]) => closing),
				...sharedWrites(store, async () => {}),
				createProject: (request, context) => store.createProject(request, context),
				deleteProject: (request, context) => store.deleteProject(request, context),
				deleteDevflow: (request, context) => store.deleteDevflow(request, context),
				updateTask: (request, context) => store.updateTask(request, context),
				deleteTask: (request, context) => store.deleteTask(request, context),
				updateDevflow: (request, context) => store.updateDevflow(request, context),
				decideGate: (draft, context) => store.decideGate({ personId, draft }, context),
				startManagedRun: (draft, context) => store.startManagedRun({ personId, draft }, context),
				stopManagedRun: (draft, context) => store.stopManagedRun({ personId, draft }, context),
				syncPrStatus: (request, context) => store.syncPrStatus(request, context),
				loadSampleProject: (request, context) => store.loadSampleProject(request, context),
			};
		},
		{ admit: admitOwner },
	);
	serveAgents(host);
});
