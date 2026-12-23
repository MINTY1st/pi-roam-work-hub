// The hub on the server: its store, the owner's object (`WorkHubRemote`), a session's agents' (`WorkHubAgentRemote`)
// and the switches of their tools. The agents' object asks at each call whether they hold Work on This device, and has
// no way to decide a gate: `decideGate` is not in its contract.

import {
	allow,
	type Ctx,
	constant,
	defineFacet,
	deny,
	forbidden,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { agentsHoldWork } from "@earendil-works/pi-roam/v1/server/control";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { WORK_HUB_SWITCHES, WorkHubToolsKind } from "./contract.ts";
import { type ReadAnswer, type ReadQuery, WorkHubAgentRemote, WorkHubRemote, type WorkHubSnapshot } from "./own.ts";
import { workHubPlugin } from "./plugin.ts";
import { serveStatusCommand } from "./server/status-command.ts";
import { serveStore, WorkHubStore } from "./server/store.ts";

/** The tools' switches, a value per tools thing. */
const WorkHubSwitches = workHubPlugin.thingValue(WorkHubToolsKind, "switches", switchesValue(WORK_HUB_SWITCHES));

type ServerContext = Ctx<PiRoamPrincipal>;

/** What the owner's page and the agents both write, each after `check` let the call through. */
function sharedWrites(store: Reference<typeof WorkHubStore>, check: (context: ServerContext) => Promise<void>) {
	const checked =
		<Request, Answer>(write: (request: Request, context: ServerContext) => Promise<Answer>) =>
		async (request: Request, context: ServerContext): Promise<Answer> => {
			await check(context);
			return write(request, context);
		};
	return {
		updateProject: checked(store.updateProject),
		putSpec: checked(store.putSpec),
		removeSpec: checked(store.removeSpec),
		putAdr: checked(store.putAdr),
		removeAdr: checked(store.removeAdr),
		setDiagram: checked(store.setDiagram),
		createTask: checked(store.createTask),
		updateTask: checked(store.updateTask),
		deleteTask: checked(store.deleteTask),
		createDevflow: checked(store.createDevflow),
		updateDevflow: checked(store.updateDevflow),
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

export default defineFacet((host) => {
	serveStore(host);
	serveStatusCommand(host);
	serveToolSwitches(host, WorkHubToolsKind, WORK_HUB_SWITCHES, WorkHubSwitches);
	host.serve(
		WorkHubRemote,
		(_params, _principal, _admitted, self) => {
			const store = self.get(WorkHubStore, {});
			return {
				snapshot: self.derive([store.snapshot], ([snapshot]) => snapshot),
				...sharedWrites(store, async () => {}),
				createProject: (request, context) => store.createProject(request, context),
				deleteProject: (request, context) => store.deleteProject(request, context),
				deleteDevflow: (request, context) => store.deleteDevflow(request, context),
				decideGate: (request, context) => store.decideGate(request, context),
				loadSampleProject: (request, context) => store.loadSampleProject(request, context),
			};
		},
		{ admit: admitOwner },
	);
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
});
