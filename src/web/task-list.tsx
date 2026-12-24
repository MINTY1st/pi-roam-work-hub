import { Heading } from "@earendil-works/elanor-react";
import { useContext } from "react";
import { DEFAULT_DISPLAY } from "../domain/board-display.ts";
import extras from "./board-extras.module.css";
import { BoardMovesContext } from "./board-moves.tsx";
import type { LayoutProps } from "./board-view.tsx";
import { TaskExecution } from "./execution-controls.tsx";
import { ProjectBadge, useTexts } from "./hub-kit.tsx";
import { PriorityChip, type TaskCardProps, TaskDue, TaskMoves, TaskTags } from "./task-card.tsx";
import styles from "./work-hub.module.css";

export function ListGroups({ groups, cardOf }: LayoutProps) {
	const text = useTexts();
	return groups.map(({ column, tasks }) => (
		<section
			aria-label={text("column", column)}
			className={extras.group}
			data-hub-column={column}
			data-hub-list-group=""
			key={column}
		>
			<Heading level={2} size={5}>
				<span aria-hidden="true" className={styles.columnMark} />
				{text("columnCount", column, tasks.length)}
			</Heading>
			<ul className={styles.plainList}>{tasks.map(cardOf)}</ul>
		</section>
	));
}

export function TaskRow({ task, issueKey, onOpen, display = DEFAULT_DISPLAY, project }: TaskCardProps) {
	const { pendingId } = useContext(BoardMovesContext);
	return (
		<li
			aria-busy={pendingId === task.taskId || undefined}
			className={extras.row}
			data-hub-task={task.taskId}
			data-hub-row=""
			data-priority={task.priority}
		>
			<span aria-hidden="true" className={styles.columnMark} />
			<span className={styles.issueKey} data-hub-issue-key="">
				{issueKey}
			</span>
			<button
				aria-haspopup="dialog"
				className={styles.cardTitle}
				data-hub-task-open=""
				onClick={onOpen}
				type="button"
			>
				<span>{task.title}</span>
			</button>
			<div className={extras.details}>
				<TaskExecution task={task} />
				{display.showsTags ? <TaskTags task={task} limit={2} /> : null}
				{display.showsPriority ? <PriorityChip priority={task.priority} /> : null}
				{project === undefined ? null : <ProjectBadge project={project} />}
				{display.showsDue ? <TaskDue task={task} /> : null}
				<TaskMoves task={task} />
			</div>
		</li>
	);
}
