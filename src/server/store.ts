// The hub's store: its tables as one live snapshot, and every write in a transaction of its own. Server code of this
// plugin only: it checks no caller (`server.ts` admits them), but every value.

import { type FacetHost, type PiRoamPrincipal, query } from "@earendil-works/pi-roam/v1";
import { summaryOf } from "../domain/devflow-logic.ts";
import { LIMITS, OWNER_METHODS, SHARED_METHODS, WorkHubSnapshot } from "../own.ts";
import { workHubPlugin } from "../plugin.ts";
import { createDevflow, decideRunGate, deleteDevflow, intakeHandoff, updateDevflow } from "./devflow-writes.ts";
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
import { DevflowRunsTable, openTables, ProjectsTable, projectOf, runOf, TasksTable, taskOf } from "./tables.ts";
import { createTask, deleteTask, updateTask } from "./task-writes.ts";

export const WorkHubStore = workHubPlugin.local("store", {
	version: 2,
	params: {},
	members: { snapshot: WorkHubSnapshot, ...SHARED_METHODS, ...OWNER_METHODS },
});

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(WorkHubStore, (_params, self) => {
		const tables = openTables(self);
		/** A method that is one transaction: `write` throws to refuse, and nothing of it is kept. */
		const inTransaction =
			<Request, Answer>(write: (write: Write, request: Request) => Promise<Answer>) =>
			(request: Request, context: Parameters<typeof self.tx>[1]): Promise<Answer> =>
				self.tx((transaction) => write({ transaction, tables, atMs: Date.now() }, request), context);
		return {
			snapshot: self.derive(
				[
					self.query(tables.projects, query(ProjectsTable), LIMITS.projects),
					self.query(tables.tasks, query(TasksTable), LIMITS.tasks),
					self.query(tables.runs, query(DevflowRunsTable), LIMITS.devflows),
				],
				([projectRows, taskRows, runRows]) => {
					const projects = projectRows.map(projectOf);
					const tasks = taskRows.map(taskOf);
					const devflows = runRows.map(runOf);
					return { version: 1 as const, projects, tasks, devflows, summary: summaryOf(projects, tasks, devflows) };
				},
			),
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
			deleteTask: inTransaction((write, { taskId }) => deleteTask(write, taskId)),
			createDevflow: inTransaction(createDevflow),
			updateDevflow: inTransaction(updateDevflow),
			deleteDevflow: inTransaction((write, { runId }) => deleteDevflow(write, runId)),
			decideGate: inTransaction(decideRunGate),
			intakeHandoff: inTransaction(intakeHandoff),
			loadSampleProject: inTransaction(loadSampleProject),
		};
	});
}
