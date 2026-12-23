// The hub at a glance: what waits for the owner first, then the numbers, the board in short and the projects.

import { Card, Stack, Text } from "@earendil-works/elanor-react";
import { sortedRuns } from "../domain/devflow-logic.ts";
import { isTaskOverdue, localDay } from "../domain/timeline-logic.ts";
import { TASK_COLUMNS } from "../own.ts";
import { GateChip } from "./devflow-view.tsx";
import { EmptyHub, HubLink, Section, useHub, useTexts } from "./hub-kit.tsx";
import { ProjectCard } from "./projects-view.tsx";
import styles from "./work-hub.module.css";

export function Overview() {
	const text = useTexts();
	const { projects, tasks, summary } = useHub();
	const active = projects.filter(({ status }) => status === "active");
	return (
		<Stack align="stretch" gap="xLarge">
			{projects.length === 0 ? (
				<Card>
					<EmptyHub />
				</Card>
			) : null}
			<NeedsAttention />
			<div className={styles.metrics}>
				<Card label={text("activeProjects")} value={text("count", summary.activeProjectsCount)} />
				<Card label={text("tasksUnderWay")} value={text("count", summary.inProgressTasksCount)} />
				<Card label={text("approvalsWaiting")} value={text("count", summary.pendingApprovalsCount)} />
				<Card label={text("runsWithFindings")} value={text("count", summary.mustFixRunsCount)} />
			</div>
			<Section
				actions={<HubLink route={{ view: "board" }}>{text("boardAndTimeline")}</HubLink>}
				title={text("board")}
			>
				<ul className={styles.plainRow}>
					{TASK_COLUMNS.map((column) => (
						<li key={column}>
							{text("columnCount", column, tasks.filter((task) => task.column === column).length)}
						</li>
					))}
				</ul>
			</Section>
			<Section
				actions={<HubLink route={{ view: "projects" }}>{text("projects")}</HubLink>}
				title={text("activeProjects")}
			>
				{active.length === 0 ? <Text>{text("noProjects")}</Text> : null}
				<ul className={styles.cards}>
					{active.map((project) => (
						<ProjectCard key={project.projectId} project={project} />
					))}
				</ul>
			</Section>
		</Stack>
	);
}

/** The runs at the owner's gate or sent back, and the tasks past their day. */
function NeedsAttention() {
	const text = useTexts();
	const { devflows, tasks } = useHub();
	const runs = sortedRuns(devflows).urgent;
	const today = localDay(new Date());
	const overdue = tasks.filter((task) => isTaskOverdue(task, today));
	return (
		<Section title={text("needsAttention")}>
			{runs.length + overdue.length === 0 ? <Text>{text("nothingWaits")}</Text> : null}
			<ul className={styles.plainList}>
				{runs.map((run) => (
					<li className={styles.line} key={run.runId}>
						<GateChip status={run.gateStatus} />
						<HubLink route={{ view: "devflow", runId: run.runId }}>{run.title}</HubLink>
						<span className={styles.muted}>{text("stage", run.currentStage)}</span>
					</li>
				))}
				{overdue.map((task) => (
					<li className={styles.line} key={task.taskId}>
						<span className={styles.late}>{text("overdue", task.dueDate ?? "")}</span>
						<HubLink route={{ view: "project", projectId: task.projectId, tab: "tasks" }}>{task.title}</HubLink>
					</li>
				))}
			</ul>
		</Section>
	);
}
