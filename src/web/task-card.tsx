// One task on the board, and the form that makes or changes one.

import { Card, Chip, Form, Heading, IconButton, Stack } from "@earendil-works/elanor-react";
import { ChevronLeftIcon, ChevronRightIcon, ErrorLine, useAction } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, use, useState } from "react";
import type { ProjectId } from "../contract.ts";
import { type BoardDisplay, DEFAULT_DISPLAY } from "../domain/board-display.ts";
import { isDateRange } from "../domain/domain.ts";
import { isTaskOverdue, localDay } from "../domain/timeline-logic.ts";
import {
	LIMITS,
	type Project,
	TASK_COLUMNS,
	TASK_PRIORITIES,
	type Task,
	type TaskColumn,
	type TaskPriority,
} from "../own.ts";
import extras from "./board-extras.module.css";
import { BoardMovesContext } from "./board-moves.tsx";
import { TaskExecution } from "./execution-controls.tsx";
import {
	Choice,
	DayField,
	FormFoot,
	isSessionText,
	optionsOf,
	ProjectBadge,
	ProjectChoice,
	SessionField,
	SessionLink,
	TextField,
	useHub,
	useTexts,
} from "./hub-kit.tsx";
import styles from "./work-hub.module.css";

const PRIORITY_TONES = { low: "neutral", medium: "neutral", high: "warning", urgent: "negative" } as const;

type TaskCardProps = {
	readonly task: Task;
	readonly issueKey: string | undefined;
	/** Its project, where the place doesn't name it already. */
	readonly project?: Project;
	readonly display?: BoardDisplay;
	readonly onOpen: () => void;
};

/** What tells one task from the others; the rest is in its details, which a press anywhere on the card opens. */
export function TaskCard({ task, issueKey, project, display = DEFAULT_DISPLAY, onOpen }: TaskCardProps) {
	const { taskId, title, priority } = task;
	const { dragging, pendingId, cardProps } = use(BoardMovesContext);
	return (
		<Card
			{...cardProps(task)}
			aria-busy={pendingId === taskId ? true : undefined}
			className={`${extras.movable} ${styles.surfaceCard} ${styles.interactiveCard} ${styles.accentCard} ${styles.taskCard}`}
			data-hub-dragging={dragging?.taskId === taskId ? "" : undefined}
			data-hub-task={taskId}
			data-priority={priority}
			data-tone={priority === "medium" ? "information" : PRIORITY_TONES[priority]}
			render={<li />}
		>
			<div className={styles.taskMeta}>
				<span className={styles.issueKey} data-hub-issue-key="">
					{issueKey}
				</span>
				{project === undefined ? null : <ProjectBadge project={project} />}
			</div>
			<Heading level={3} size={6}>
				<button
					aria-haspopup="dialog"
					className={styles.cardTitle}
					data-hub-task-open=""
					onClick={onOpen}
					type="button"
				>
					<span className={styles.clamp2}>{title}</span>
				</button>
			</Heading>
			<TaskExecution task={task} />
			<TaskFoot display={display} task={task} />
		</Card>
	);
}

function TaskFoot({ task, display }: { readonly task: Task; readonly display: BoardDisplay }) {
	const { showsPriority, showsDue, showsTags } = display;
	const { priority, sessionId, tags } = task;
	return (
		<div className={styles.line}>
			{showsPriority ? <PriorityChip priority={priority} /> : null}
			{showsDue ? <TaskDue task={task} /> : null}
			{showsTags ? <TaskTags limit={3} tags={tags} /> : null}
			<SessionLink sessionId={sessionId} />
			<TaskMoves task={task} />
		</div>
	);
}

/** The first tags, and how many more there are. */
export function TaskTags({ tags, limit }: { readonly tags: readonly string[]; readonly limit: number }) {
	const more = tags.length - limit;
	return (
		<>
			{tags.slice(0, limit).map((tag) => (
				<Chip.Root density="compact" key={tag} variant="outline">
					<Chip.Label>{tag}</Chip.Label>
				</Chip.Root>
			))}
			{more > 0 ? <span className={styles.muted}>+{more}</span> : null}
		</>
	);
}

export function TaskDue({ task }: { readonly task: Task }) {
	const text = useTexts();
	const { dueDate } = task;
	if (dueDate === null) return null;
	const isOverdue = isTaskOverdue(task, localDay(new Date()));
	return (
		<span className={isOverdue ? styles.late : styles.muted}>{text(isOverdue ? "overdue" : "due", dueDate)}</span>
	);
}

export function PriorityChip({ priority }: { readonly priority: TaskPriority }) {
	const text = useTexts();
	return (
		<Chip.Root
			density="compact"
			semantic={PRIORITY_TONES[priority]}
			variant={priority === "low" ? "outline" : "soft"}
		>
			<Chip.Label>{text("priority", priority)}</Chip.Label>
		</Chip.Root>
	);
}

/** Moves the task one column either way. */
export function TaskMoves({ task }: { readonly task: Task }) {
	const text = useTexts();
	const { hub } = useHub();
	const action = useAction();
	const { taskId, title, column } = task;
	const at = TASK_COLUMNS.indexOf(column);
	const step = (next: TaskColumn | undefined, icon: ReactNode) =>
		next === undefined ? null : (
			<IconButton
				aria-label={text("moveTo", title, next)}
				density="compact"
				disabled={action.pending}
				onClick={() => void action.run((context) => hub.updateTask({ taskId, column: next }, context))}
			>
				{icon}
			</IconButton>
		);
	return (
		<>
			<span className={styles.taskMoves}>
				{step(TASK_COLUMNS[at - 1], <ChevronLeftIcon />)}
				{step(TASK_COLUMNS[at + 1], <ChevronRightIcon />)}
			</span>
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</>
	);
}

type TaskFormProps = {
	readonly task?: Task;
	/** The project it is in, or the one offered first. */
	readonly projectId?: ProjectId;
	/** The session a new one starts with. */
	readonly sessionId?: string;
	readonly onClose: () => void;
};

type TaskFields = {
	readonly title: string;
	readonly description: string;
	readonly priority: TaskPriority;
	readonly startDate: string;
	readonly dueDate: string;
	readonly tags: string;
	readonly sessionId: string;
};

function fieldsOf(task: Task | undefined, sessionId: string): TaskFields {
	return {
		title: task?.title ?? "",
		description: task?.description ?? "",
		priority: task?.priority ?? "medium",
		startDate: task?.startDate ?? "",
		dueDate: task?.dueDate ?? "",
		tags: task?.tags.join(", ") ?? "",
		sessionId: task === undefined ? sessionId : (task.sessionId ?? ""),
	};
}

const orNull = (value: string) => (value === "" ? null : value);

/** The fields as the server takes them. */
function draftOf({ title, description, priority, startDate, dueDate, tags, sessionId }: TaskFields) {
	const words = tags.split(/[,、]/).map((tag) => tag.trim());
	return {
		title: title.trim(),
		description,
		priority,
		startDate: orNull(startDate),
		dueDate: orNull(dueDate),
		tags: [...new Set(words.filter((tag) => tag !== ""))],
		sessionId: orNull(sessionId.trim()),
	};
}

export function TaskForm({ task, projectId, sessionId = "", onClose }: TaskFormProps) {
	const text = useTexts();
	const { hub, projects } = useHub();
	const action = useAction();
	const [fields, setFields] = useState(() => fieldsOf(task, sessionId));
	const [chosen, setChosen] = useState(projectId ?? projects[0]?.projectId ?? null);
	const draft = draftOf(fields);
	const hasDates = isDateRange(draft.startDate, draft.dueDate);
	const submit = async () => {
		const saved = await action.run(async (context) => {
			if (task !== undefined) await hub.updateTask({ taskId: task.taskId, ...draft }, context);
			else if (chosen !== null) await hub.createTask({ projectId: chosen, ...draft }, context);
		});
		if (saved.kind === "done") onClose();
	};
	return (
		<Card className={styles.surfaceCard}>
			<Form
				aria-label={task === undefined ? text("newTask") : text("edit", task.title)}
				onFormSubmit={() => void submit()}
			>
				<Stack align="stretch" gap="medium">
					{projectId === undefined ? <ProjectChoice onPick={setChosen} value={chosen} /> : null}
					<TaskFieldList
						fields={fields}
						hasDates={hasDates}
						onChange={(changed) => setFields({ ...fields, ...changed })}
					/>
					<FormFoot
						act={text("save")}
						action={action}
						disabled={draft.title === "" || !hasDates || !isSessionText(fields.sessionId)}
						onCancel={onClose}
					/>
				</Stack>
			</Form>
		</Card>
	);
}

type TaskFieldListProps = {
	readonly fields: TaskFields;
	readonly hasDates: boolean;
	readonly onChange: (changed: Partial<TaskFields>) => void;
};

function TaskFieldList({ fields, hasDates, onChange }: TaskFieldListProps) {
	const text = useTexts();
	return (
		<>
			<TextField
				label={text("titleField")}
				max={LIMITS.title}
				onChange={(title) => onChange({ title })}
				required
				value={fields.title}
			/>
			<TextField
				label={text("description")}
				max={LIMITS.text}
				onChange={(description) => onChange({ description })}
				rows={3}
				value={fields.description}
			/>
			<Choice<TaskPriority>
				label={text("priorityField")}
				onPick={(priority) => onChange({ priority })}
				options={optionsOf(TASK_PRIORITIES, (value) => text("priority", value))}
				value={fields.priority}
			/>
			<DayField
				label={text("startDate")}
				onChange={(startDate) => onChange({ startDate })}
				value={fields.startDate}
			/>
			<DayField
				label={text("dueDate")}
				onChange={(dueDate) => onChange({ dueDate })}
				problem={hasDates ? undefined : text("dateProblem")}
				value={fields.dueDate}
			/>
			<TextField
				label={text("tagsField")}
				max={LIMITS.summary}
				onChange={(tags) => onChange({ tags })}
				value={fields.tags}
			/>
			<SessionField onChange={(sessionId) => onChange({ sessionId })} value={fields.sessionId} />
		</>
	);
}
