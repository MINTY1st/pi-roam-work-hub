// The tasks over time: bars on a wide page, an agenda by day on a phone; those without dates apart.

import { Heading, Stack, Text } from "@earendil-works/elanor-react";
import { useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { buildTimelineModel, localDay, type TimelineItem, type TimelineModel } from "../domain/timeline-logic.ts";
import type { Task } from "../own.ts";
import { Section, SessionLink, useTexts } from "./hub-kit.tsx";
import { PriorityChip } from "./task-card.tsx";
import styles from "./work-hub.module.css";

export function TimelineView({ tasks }: { readonly tasks: readonly Task[] }) {
	const text = useTexts();
	const narrow = useNarrowViewport();
	const model = buildTimelineModel(tasks, localDay(new Date()));
	return (
		<Stack align="stretch" gap="large">
			{tasks.length === 0 ? <Text>{text("noTasks")}</Text> : null}
			{model.items.length === 0 ? null : narrow ? <Agenda items={model.items} /> : <Bars model={model} />}
			{model.unscheduled.length === 0 ? null : (
				<Section title={text("unscheduled")}>
					<ul className={styles.plainList}>
						{model.unscheduled.map((task) => (
							<li className={styles.line} key={task.taskId}>
								<TaskLine task={task} />
							</li>
						))}
					</ul>
				</Section>
			)}
		</Stack>
	);
}

function TaskLine({ task }: { readonly task: Task }) {
	const text = useTexts();
	return (
		<>
			<strong>{task.title}</strong>
			<span className={styles.muted}>{text("column", task.column)}</span>
			<PriorityChip priority={task.priority} />
			<SessionLink sessionId={task.sessionId} />
		</>
	);
}

function DayRange({ item }: { readonly item: TimelineItem }) {
	const text = useTexts();
	return (
		<span className={item.isOverdue ? styles.late : styles.muted}>
			{item.isOverdue ? text("overdue", item.dueDate) : text("range", item.startDate, item.dueDate)}
		</span>
	);
}

function Bars({ model }: { readonly model: TimelineModel }) {
	const text = useTexts();
	const { items, firstDay, lastDay, todayPercent } = model;
	return (
		<table className={styles.timeline} data-hub-timeline="bars">
			<thead>
				<tr>
					<th scope="col">{text("titleField")}</th>
					<th className={styles.track} scope="col">
						<span className={styles.scale}>
							<span>{firstDay}</span>
							<span>{lastDay}</span>
						</span>
					</th>
				</tr>
			</thead>
			<tbody>
				{items.map((item) => (
					<tr key={item.task.taskId}>
						<th scope="row">
							<span className={styles.line}>
								<TaskLine task={item.task} />
							</span>
						</th>
						<td className={styles.track}>
							<DayRange item={item} />
							<div aria-hidden="true" className={styles.rail}>
								{todayPercent === null ? null : (
									<span className={styles.today} style={{ insetInlineStart: `${todayPercent}%` }} />
								)}
								<span
									className={styles.bar}
									data-late={item.isOverdue}
									data-milestone={item.isMilestone}
									style={{ insetInlineStart: `${item.startPercent}%`, inlineSize: `${item.widthPercent}%` }}
								/>
							</div>
						</td>
					</tr>
				))}
			</tbody>
		</table>
	);
}

/** Each day a task starts, with the tasks that start on it. */
function Agenda({ items }: { readonly items: readonly TimelineItem[] }) {
	const text = useTexts();
	const today = localDay(new Date());
	const days = [...Map.groupBy(items, (item) => item.startDate)];
	return (
		<ol className={styles.plainList} data-hub-timeline="agenda">
			{days.map(([day, starting]) => (
				<li key={day}>
					<Heading level={2} size={5}>
						{day === today ? `${day} (${text("today")})` : day}
					</Heading>
					<ul className={styles.agendaDay}>
						{starting.map((item) => (
							<li className={styles.line} key={item.task.taskId}>
								<TaskLine task={item.task} />
								<DayRange item={item} />
							</li>
						))}
					</ul>
				</li>
			))}
		</ol>
	);
}
