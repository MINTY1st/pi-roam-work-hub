// The three views of the pane beside a chat. Each is one column of what the full hub shows side by side.

import { Button, Card, Stack, Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { AddIcon } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { ProjectId, TaskId } from "../contract.ts";
import { issueKeysOf, projectsByStatus } from "../domain/board-logic.ts";
import { initialSideColumn } from "../domain/side-pane-logic.ts";
import type { DevflowRun, Project, Task } from "../own.ts";
import { Column, ColumnSwitch, inColumn } from "./board-view.tsx";
import { TaskDetailDrawer, useDetail } from "./detail-drawer.tsx";
import { RunSections, StageDetailPane } from "./devflow-view.tsx";
import { RunControls, RunStateChip, urgentTone } from "./execution-controls.tsx";
import { Disclosure, HandoffButton, HubLink, ProjectBadge, useHub, useTexts } from "./hub-kit.tsx";
import { ProjectCard } from "./projects-view.tsx";
import { TaskCard, TaskForm } from "./task-card.tsx";
import styles from "./work-hub.module.css";

type SideBoardProps = {
	readonly tasks: readonly Task[];
	readonly devflows: readonly DevflowRun[];
	/** The tasks that come before the others of their column. */
	readonly first: ReadonlySet<TaskId> | undefined;
	/** The one project that the pane shows, if it is one. */
	readonly projectId: ProjectId | undefined;
	readonly session: SessionId;
	readonly onOpenApprovals: () => void;
};

export function SideBoard({ tasks, devflows, first, projectId, session, onOpenApprovals }: SideBoardProps) {
	const text = useTexts();
	const [adding, setAdding] = useState(false);
	const approvals = devflows.filter(({ gateStatus }) => gateStatus === "awaiting_approval").length;
	return (
		<Stack align="stretch" gap="medium">
			{approvals === 0 ? null : (
				<div className={styles.attentionStrip}>
					<span>{text("projectApprovals", approvals)}</span>
					<Button density="compact" hierarchy="tertiary" onClick={onOpenApprovals}>
						{text("openApprovals")}
					</Button>
				</div>
			)}
			<div className={styles.toolbar}>
				<Button density="compact" iconStart={<AddIcon />} onClick={() => setAdding(true)}>
					{text("newTask")}
				</Button>
				<HandoffButton />
			</div>
			{adding ? <TaskForm onClose={() => setAdding(false)} projectId={projectId} sessionId={session} /> : null}
			<OneColumn first={first} showsProject={projectId === undefined} tasks={tasks} />
		</Stack>
	);
}

type OneColumnProps = Pick<SideBoardProps, "tasks" | "first"> & { readonly showsProject: boolean };

/** One column of the board at a time, and the details of the task that was pressed. */
function OneColumn({ tasks, first, showsProject }: OneColumnProps) {
	const { tasks: everyTask, projects } = useHub();
	const [column, setColumn] = useState(() => initialSideColumn(tasks));
	const detail = useDetail<TaskId>();
	const issueKeys = issueKeysOf(everyTask, projects);
	const isLater = ({ taskId }: Task) => Number(first?.has(taskId) !== true);
	const shown = inColumn(tasks, column).toSorted((left, right) => isLater(left) - isLater(right));
	return (
		<>
			<ColumnSwitch chosen={column} onChoose={setColumn} tasks={tasks} />
			<Column
				cardOf={(task) => (
					<TaskCard
						issueKey={issueKeys.get(task.taskId)}
						key={task.taskId}
						onOpen={() => detail.show(task.taskId)}
						project={showsProject ? projects.find((project) => project.projectId === task.projectId) : undefined}
						task={task}
					/>
				)}
				column={column}
				tasks={shown}
			/>
			<TaskDetailDrawer detail={detail} issueKeys={issueKeys} />
		</>
	);
}

export function SideProjects({ projects }: { readonly projects: readonly Project[] }) {
	return (
		<ul className={styles.plainList}>
			{projectsByStatus(projects).map((project) => (
				<ProjectCard key={project.projectId} project={project}>
					<SettledSpecs project={project} />
				</ProjectCard>
			))}
		</ul>
	);
}

function SettledSpecs({ project: { specs } }: { readonly project: Project }) {
	const text = useTexts();
	if (specs.length === 0) return null;
	return (
		<Disclosure label={text("settledSpecs", specs.length)}>
			<ul className={styles.plainList}>
				{specs.map(({ specId, title }) => (
					<li key={specId}>{title}</li>
				))}
			</ul>
		</Disclosure>
	);
}

export function SideRuns({ runs }: { readonly runs: readonly DevflowRun[] }) {
	const text = useTexts();
	return (
		<Stack align="stretch" gap="large">
			{runs.length === 0 ? <Text>{text("noRuns")}</Text> : null}
			<RunSections cardOf={(run) => <SideRunCard key={run.runId} run={run} />} runs={runs} />
		</Stack>
	);
}

/** A run with its current stage only; its other stages and its history are in the full hub, at its title. */
function SideRunCard({ run }: { readonly run: DevflowRun }) {
	const { projects } = useHub();
	const { runId, projectId, title, currentStage } = run;
	const project = projects.find((candidate) => candidate.projectId === projectId);
	return (
		<Card
			className={`${styles.surfaceCard} ${styles.accentCard}`}
			data-hub-run={runId}
			data-tone={urgentTone(run)}
			render={<article aria-label={title} />}
		>
			<Stack align="stretch" gap="medium">
				<div className={styles.line}>
					<HubLink route={{ view: "devflow", runId }}>{title}</HubLink>
					<RunStateChip run={run} />
					{project === undefined ? null : <ProjectBadge project={project} />}
				</div>
				<StageDetailPane run={run} selected={currentStage} />
				<RunControls run={run} />
			</Stack>
		</Card>
	);
}
