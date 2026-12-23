// One task on the board, and the form that makes or changes one.

import { Card, Chip, Form, Heading, IconButton, Stack } from "@earendil-works/elanor-react";
import { ChevronLeftIcon, ChevronRightIcon, EditIcon, ErrorLine, useAction } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useState } from "react";
import type { ProjectId } from "../contract.ts";
import { isDateRange } from "../domain/domain.ts";
import { isTaskOverdue, localDay } from "../domain/timeline-logic.ts";
import { LIMITS, TASK_COLUMNS, TASK_PRIORITIES, type Task, type TaskColumn, type TaskPriority } from "../own.ts";
import {
	Choice,
	DayField,
	FormFoot,
	HubLink,
	isSessionText,
	optionsOf,
	ProjectChoice,
	RemoveButton,
	SessionField,
	SessionLink,
	TextField,
	useHub,
	useTexts,
} from "./hub-kit.tsx";
import styles from "./work-hub.module.css";

const PRIORITY_TONES = { low: "neutral", medium: "neutral", high: "warning", urgent: "negative" } as const;

export function TaskCard({ task }: { readonly task: Task }) {
	const [editing, setEditing] = useState(false);
	if (editing)
		return (
			<li>
				<TaskForm onClose={() => setEditing(false)} projectId={task.projectId} task={task} />
			</li>
		);
	return (
		<Card data-hub-task={task.taskId} render={<li />}>
			<Stack align="stretch" gap="small">
				<TaskHead onEdit={() => setEditing(true)} task={task} />
				<TaskFacts task={task} />
				<TaskMoves task={task} />
			</Stack>
		</Card>
	);
}

function TaskHead({ task, onEdit }: { readonly task: Task; readonly onEdit: () => void }) {
	const text = useTexts();
	const { hub } = useHub();
	const { taskId, title } = task;
	return (
		<Stack align="start" direction="row" gap="auto">
			<Heading level={3} size={6}>
				{title}
			</Heading>
			<Stack direction="row" gap="xxSmall">
				<IconButton aria-label={text("edit", title)} density="compact" onClick={onEdit}>
					<EditIcon />
				</IconButton>
				<RemoveButton
					name={title}
					onConfirm={async (context) => {
						await hub.deleteTask({ taskId }, context);
					}}
				/>
			</Stack>
		</Stack>
	);
}

export function PriorityChip({ priority }: { readonly priority: TaskPriority }) {
	const text = useTexts();
	return (
		<Chip.Root density="compact" semantic={PRIORITY_TONES[priority]} variant="soft">
			<Chip.Label>{text("priority", priority)}</Chip.Label>
		</Chip.Root>
	);
}

function TaskFacts({ task }: { readonly task: Task }) {
	const text = useTexts();
	const { projects } = useHub();
	const { projectId, description, priority, dueDate, tags, sessionId } = task;
	const project = projects.find((candidate) => candidate.projectId === projectId);
	const isOverdue = isTaskOverdue(task, localDay(new Date()));
	return (
		<>
			{description === "" ? null : <p className={styles.written}>{description}</p>}
			<Stack align="center" direction="row" gap="small" wrap="wrap">
				<PriorityChip priority={priority} />
				{project === undefined ? null : (
					<HubLink route={{ view: "project", projectId, tab: "tasks" }}>{project.title}</HubLink>
				)}
				{dueDate === null ? null : (
					<span className={isOverdue ? styles.late : styles.muted}>
						{text(isOverdue ? "overdue" : "due", dueDate)}
					</span>
				)}
				{tags.map((tag) => (
					<Chip.Root density="compact" key={tag} variant="soft">
						<Chip.Label>{tag}</Chip.Label>
					</Chip.Root>
				))}
				<SessionLink sessionId={sessionId} />
			</Stack>
		</>
	);
}

/** The task's column: one step either way, or any of them. */
function TaskMoves({ task }: { readonly task: Task }) {
	const text = useTexts();
	const { hub } = useHub();
	const action = useAction();
	const { taskId, title, column } = task;
	const at = TASK_COLUMNS.indexOf(column);
	const move = (next: TaskColumn) => void action.run((context) => hub.updateTask({ taskId, column: next }, context));
	const step = (next: TaskColumn | undefined, icon: ReactNode) =>
		next === undefined ? null : (
			<IconButton
				aria-label={text("moveTo", title, next)}
				density="compact"
				disabled={action.pending}
				onClick={() => move(next)}
			>
				{icon}
			</IconButton>
		);
	return (
		<>
			<Stack align="center" direction="row" gap="small">
				{step(TASK_COLUMNS[at - 1], <ChevronLeftIcon />)}
				<Choice
					disabled={action.pending}
					label={text("columnOf", title)}
					onPick={move}
					options={optionsOf(TASK_COLUMNS, (value) => text("column", value))}
					quiet
					value={column}
				/>
				{step(TASK_COLUMNS[at + 1], <ChevronRightIcon />)}
			</Stack>
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</>
	);
}

type TaskFormProps = {
	readonly task?: Task;
	/** The project it is in, or the one offered first. */
	readonly projectId?: ProjectId;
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

function fieldsOf(task: Task | undefined): TaskFields {
	return {
		title: task?.title ?? "",
		description: task?.description ?? "",
		priority: task?.priority ?? "medium",
		startDate: task?.startDate ?? "",
		dueDate: task?.dueDate ?? "",
		tags: task?.tags.join(", ") ?? "",
		sessionId: task?.sessionId ?? "",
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

export function TaskForm({ task, projectId, onClose }: TaskFormProps) {
	const text = useTexts();
	const { hub, projects } = useHub();
	const action = useAction();
	const [fields, setFields] = useState(() => fieldsOf(task));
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
		<Card>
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
