import { Heading } from "@earendil-works/elanor-react";
import type { LayoutProps } from "./board-view.tsx";
import { useTexts } from "./hub-kit.tsx";
import type { TaskCardProps } from "./task-card.tsx";
import styles from "./work-hub.module.css";

export function ListGroups({ groups, cardOf }: LayoutProps) {
	const text = useTexts();
	return groups.map(({ column, tasks }) => (
		<section aria-label={text("column", column)} data-hub-column={column} data-hub-list-group="" key={column}>
			<Heading level={2} size={5}>
				<span aria-hidden="true" className={styles.columnMark} />
				{text("columnCount", column, tasks.length)}
			</Heading>
			<ul className={styles.plainList}>{tasks.map(cardOf)}</ul>
		</section>
	));
}

export function TaskRow({ task }: TaskCardProps) {
	return (
		<li data-hub-task={task.taskId} data-hub-row="" data-priority={task.priority}>
			{task.title}
		</li>
	);
}
