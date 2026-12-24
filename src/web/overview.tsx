// The hub at a glance: what waits for the owner first, then the numbers, the board in short and the projects.

import { Card, Stack, Text } from "@earendil-works/elanor-react";
import { sortedRuns } from "../domain/devflow-logic.ts";
import { isTaskOverdue, localDay } from "../domain/timeline-logic.ts";
import { TASK_COLUMNS } from "../own.ts";
import { GateChip } from "./devflow-view.tsx";
import { EmptyHub, HubLink, Section, useHub, useTexts } from "./hub-kit.tsx";
import { ProjectList } from "./projects-view.tsx";
import styles from "./work-hub.module.css";

export function Overview() {
	const text = useTexts();
	const { projects, tasks } = useHub();
	const active = projects.filter(({ status }) => status === "active");
	return (
		<Stack align="stretch" gap="xLarge">
			{projects.length === 0 ? (
				<Card className={styles.surfaceCard}>
					<EmptyHub />
				</Card>
			) : null}
			<NeedsAttention />
			<Metrics />
			<Section
				actions={<HubLink route={{ view: "board" }}>{text("boardAndTimeline")}</HubLink>}
				title={text("board")}
			>
				<ul className={styles.plainRow}>
					{TASK_COLUMNS.map((column) => (
						<li className={styles.countPill} data-hub-count={column} key={column}>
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
				<ProjectList projects={active} />
			</Section>
		</Stack>
	);
}

/** The hub in numbers; one above zero shows in its color. */
function Metrics() {
	const text = useTexts();
	const { summary } = useHub();
	const metrics = [
		["activeProjects", summary.activeProjectsCount, "positive"],
		["tasksUnderWay", summary.inProgressTasksCount, "information"],
		["approvalsWaiting", summary.pendingApprovalsCount, "warning"],
		["runsWithFindings", summary.mustFixRunsCount, "negative"],
	] as const;
	return (
		<div className={styles.metrics}>
			{metrics.map(([label, count, tone]) => (
				<Card
					className={`${styles.surfaceCard} ${styles.accentCard}`}
					data-hub-metric={label}
					data-tone={count > 0 ? tone : undefined}
					key={label}
					label={text(label)}
					value={text("count", count)}
				/>
			))}
		</div>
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
					<li
						className={`${styles.surfaceCard} ${styles.accentCard} ${styles.line}`}
						data-attention={run.gateStatus}
						data-tone={run.gateStatus === "awaiting_approval" ? "warning" : "negative"}
						key={run.runId}
					>
						<GateChip status={run.gateStatus} />
						<HubLink route={{ view: "devflow", runId: run.runId }}>{run.title}</HubLink>
						<span className={styles.muted}>{text("stage", run.currentStage)}</span>
					</li>
				))}
				{overdue.map((task) => (
					<li
						className={`${styles.surfaceCard} ${styles.accentCard} ${styles.line}`}
						data-attention="overdue"
						data-tone="negative"
						key={task.taskId}
					>
						<span className={styles.late}>{text("overdue", task.dueDate ?? "")}</span>
						<HubLink route={{ view: "project", projectId: task.projectId, tab: "tasks" }}>{task.title}</HubLink>
					</li>
				))}
			</ul>
		</Section>
	);
}
