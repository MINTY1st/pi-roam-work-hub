// Where tasks stand on a time line, in percent of its days. Pure: days are `YYYY-MM-DD` texts, today is given.

import type { Task } from "../own.ts";

export interface TimelineItem {
	readonly task: Task;
	readonly startDate: string;
	readonly dueDate: string;
	readonly startPercent: number;
	readonly widthPercent: number;
	/** One day: a task with one date only, or with the same two. */
	readonly isMilestone: boolean;
	readonly isOverdue: boolean;
}

export interface TimelineModel {
	readonly firstDay: string;
	readonly lastDay: string;
	readonly dayCount: number;
	/** Where today begins, or null outside the line's days. */
	readonly todayPercent: number | null;
	readonly items: readonly TimelineItem[];
	readonly unscheduled: readonly Task[];
}

const DAY_MS = 86_400_000;
const LEAST_DAYS = 7;

const dayNumber = (day: string): number => Date.parse(`${day}T00:00:00Z`) / DAY_MS;
const dayText = (day: number): string => new Date(day * DAY_MS).toISOString().slice(0, 10);

/** Whether a task's due day has passed while it is not done. */
export function isTaskOverdue({ dueDate, column }: Pick<Task, "dueDate" | "column">, today: string): boolean {
	return dueDate !== null && dueDate < today && column !== "done";
}

/** The day in this browser's time zone. */
export function localDay(date: Date): string {
	const pad = (part: number) => String(part).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

interface Span {
	readonly task: Task;
	readonly startDate: string;
	readonly dueDate: string;
}

function spanOf(task: Task): Span[] {
	const startDate = task.startDate ?? task.dueDate;
	const dueDate = task.dueDate ?? task.startDate;
	return startDate === null || dueDate === null ? [] : [{ task, startDate, dueDate }];
}

export function buildTimelineModel(tasks: readonly Task[], today: string): TimelineModel {
	const spans = tasks
		.flatMap(spanOf)
		.sort(
			(left, right) => left.startDate.localeCompare(right.startDate) || left.dueDate.localeCompare(right.dueDate),
		);
	const starts = spans.map(({ startDate }) => dayNumber(startDate));
	const dues = spans.map(({ dueDate }) => dayNumber(dueDate));
	const first = spans.length === 0 ? dayNumber(today) : Math.min(...starts);
	const last = Math.max(first + LEAST_DAYS - 1, ...dues);
	const dayCount = last - first + 1;
	const percent = (days: number) => (days * 100) / dayCount;
	const todayOffset = dayNumber(today) - first;
	return {
		firstDay: dayText(first),
		lastDay: dayText(last),
		dayCount,
		todayPercent: todayOffset >= 0 && todayOffset < dayCount ? percent(todayOffset) : null,
		items: spans.map((span) => ({
			...span,
			startPercent: percent(dayNumber(span.startDate) - first),
			widthPercent: percent(dayNumber(span.dueDate) - dayNumber(span.startDate) + 1),
			isMilestone: span.startDate === span.dueDate,
			isOverdue: isTaskOverdue(span.task, today),
		})),
		unscheduled: tasks.filter((task) => task.startDate === null && task.dueDate === null),
	};
}
