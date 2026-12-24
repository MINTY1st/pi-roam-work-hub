// The board as a list: a line for each task, under its column.

import { Heading } from "@earendil-works/elanor-react";
import { type ReactNode, use } from "react";
import type { ProjectId } from "../contract.ts";
import type { BoardDisplay } from "../domain/board-display.ts";
import type { Project, Task, TaskColumn } from "../own.ts";
import styles from "./board-extras.module.css";
import { BoardMovesContext } from "./board-moves.tsx";
import { TaskExecution } from "./execution-controls.tsx";
import { ProjectBadge, useTexts } from "./hub-kit.tsx";
import { PriorityChip, TaskDue, TaskMoves, TaskTags } from "./task-card.tsx";
import hub from "./work-hub.module.css";

/** What draws some tasks by their columns: as columns side by side, or as a list. */
export type LayoutProps = {
	readonly tasks: readonly Task[];
	/** The columns to draw for the tasks of one place. */
	readonly columnsOf: (tasks: readonly Task[]) => readonly TaskColumn[];
	readonly inColumn: (tasks: readonly Task[], column: TaskColumn) => readonly Task[];
	readonly cardOf: (task: Task) => ReactNode;
	/** The project whose lane they are in, if any. */
	readonly lane?: ProjectId;
};

export function ListGroups({ tasks, columnsOf, inColumn, cardOf }: LayoutProps) {
	const text = useTexts();
	return (
		<div className={styles.list}>
			{columnsOf(tasks).map((column) => {
				const own = inColumn(tasks, column);
				return (
					<section
						aria-label={text("column", column)}
						data-hub-column={column}
						data-hub-list-group=""
						key={column}
					>
						<Heading className={styles.groupName} level={2} size={6}>
							<span aria-hidden="true" className={hub.columnMark} />
							{text("columnCount", column, own.length)}
						</Heading>
						<ul className={styles.rows}>{own.map(cardOf)}</ul>
					</section>
				);
			})}
		</div>
	);
}

type TaskRowProps = {
	readonly task: Task;
	readonly issueKey: string | undefined;
	/** Its project, where the place doesn't name it already. */
	readonly project?: Project;
	readonly display: BoardDisplay;
	readonly onOpen: () => void;
};

/** One task on one line, which a press anywhere on it opens. */
export function TaskRow({ task, issueKey, project, display, onOpen }: TaskRowProps) {
	const { taskId, title, priority, tags } = task;
	const { showsPriority, showsDue, showsTags } = display;
	const { pendingId } = use(BoardMovesContext);
	return (
		<li
			aria-busy={pendingId === taskId ? true : undefined}
			className={`${hub.interactiveCard} ${styles.movable} ${styles.row}`}
			data-hub-row=""
			data-hub-task={taskId}
			data-priority={priority}
		>
			<span aria-hidden="true" className={hub.columnMark} />
			<span className={hub.issueKey} data-hub-issue-key="">
				{issueKey}
			</span>
			<button
				aria-haspopup="dialog"
				className={`${hub.cardTitle} ${styles.rowTitle}`}
				data-hub-task-open=""
				onClick={onOpen}
				type="button"
			>
				{title}
			</button>
			<div className={styles.rowFacts}>
				<TaskExecution task={task} />
				{showsTags ? <TaskTags limit={2} tags={tags} /> : null}
				{showsPriority ? <PriorityChip priority={priority} /> : null}
				{project === undefined ? null : <ProjectBadge project={project} />}
				{showsDue ? <TaskDue task={task} /> : null}
				<TaskMoves task={task} />
			</div>
		</li>
	);
}
