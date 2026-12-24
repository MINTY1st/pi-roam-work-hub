// Something's details over the page: a sheet at its right, or on a phone from its bottom, with what can be done to it.

import { Chip, Drawer, IconButton, Stack } from "@earendil-works/elanor-react";
import { CloseIcon, EditIcon, ErrorLine, useAction, useNarrowViewport, usePopup } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useState } from "react";
import { isTaskOverdue, localDay } from "../domain/timeline-logic.ts";
import { TASK_COLUMNS, type Task } from "../own.ts";
import {
	Choice,
	HubLink,
	optionsOf,
	ProjectBadge,
	RemoveButton,
	type RemoveButtonProps,
	SessionLink,
	useHub,
	useTexts,
} from "./hub-kit.tsx";
import { PriorityChip, TaskForm } from "./task-card.tsx";
import styles from "./work-hub.module.css";

export type Detail<Id extends string> = {
	readonly shownId: Id | null;
	readonly isOpen: boolean;
	readonly show: (id: Id) => void;
	readonly onOpenChange: (isOpen: boolean) => void;
};

/** Which one's details are shown. The last one stays named while the drawer slides away. */
export function useDetail<Id extends string>(): Detail<Id> {
	const { open, onOpenChange } = usePopup();
	const [shownId, setShownId] = useState<Id | null>(null);
	const show = (id: Id) => {
		setShownId(id);
		onOpenChange(true);
	};
	return { shownId, isOpen: open, show, onOpenChange };
}

type DetailDrawerProps = {
	readonly kind: "task" | "spec";
	readonly detail: Pick<Detail<string>, "isOpen" | "onOpenChange">;
	/** What it shows; it closes once this is gone from the hub. */
	readonly children: ReactNode;
};

function DetailDrawer({ kind, detail, children }: DetailDrawerProps) {
	const narrow = useNarrowViewport();
	const { isOpen, onOpenChange } = detail;
	const isGone = isOpen && children === null;
	useEffect(() => {
		if (isGone) onOpenChange(false);
	}, [isGone, onOpenChange]);
	return (
		<Drawer.Root onOpenChange={onOpenChange} open={isOpen && !isGone} swipeDirection={narrow ? "down" : "right"}>
			<Drawer.Portal>
				<Drawer.Backdrop />
				<Drawer.Viewport className={styles.drawerViewport}>
					<Drawer.Popup className={styles.drawer} data-hub-drawer={kind}>
						<Drawer.Content className={styles.drawerContent}>{children}</Drawer.Content>
					</Drawer.Popup>
				</Drawer.Viewport>
			</Drawer.Portal>
		</Drawer.Root>
	);
}

type DetailHeadProps = { readonly title: string; readonly issueKey?: string; readonly actions?: ReactNode };

function DetailHead({ title, issueKey, actions }: DetailHeadProps) {
	const text = useTexts();
	return (
		<div className={styles.drawerHead}>
			<Stack align="center" direction="row" gap="auto">
				<span className={styles.issueKey}>{issueKey}</span>
				<Stack direction="row" gap="xxSmall">
					{actions}
					<Drawer.Close render={<IconButton aria-label={text("close")} density="compact" />}>
						<CloseIcon />
					</Drawer.Close>
				</Stack>
			</Stack>
			<Drawer.Title>{title}</Drawer.Title>
		</div>
	);
}

type TaskDetailDrawerProps = {
	readonly detail: Detail<Task["taskId"]>;
	readonly issueKeys: ReadonlyMap<Task["taskId"], string>;
};

export function TaskDetailDrawer({ detail, issueKeys }: TaskDetailDrawerProps) {
	const { tasks } = useHub();
	const task = tasks.find(({ taskId }) => taskId === detail.shownId);
	return (
		<DetailDrawer detail={detail} kind="task">
			{task === undefined ? null : (
				<TaskDetail
					issueKey={issueKeys.get(task.taskId)}
					key={task.taskId}
					onDeleted={() => detail.onOpenChange(false)}
					task={task}
				/>
			)}
		</DetailDrawer>
	);
}

type TaskDetailProps = {
	readonly task: Task;
	readonly issueKey: string | undefined;
	readonly onDeleted: () => void;
};

function TaskDetail({ task, issueKey, onDeleted }: TaskDetailProps) {
	const { hub } = useHub();
	const [isEditing, setIsEditing] = useState(false);
	const { taskId, projectId, title } = task;
	const onDelete: RemoveButtonProps["onConfirm"] = async (context) => {
		await hub.deleteTask({ taskId }, context);
		onDeleted();
	};
	return (
		<>
			<DetailHead
				actions={<DetailActions name={title} onDelete={onDelete} onEdit={() => setIsEditing(true)} />}
				issueKey={issueKey}
				title={title}
			/>
			{isEditing ? (
				<TaskForm onClose={() => setIsEditing(false)} projectId={projectId} task={task} />
			) : (
				<>
					<Description task={task} />
					<TaskProperties task={task} />
				</>
			)}
		</>
	);
}

type DetailActionsProps = {
	readonly name: string;
	readonly onEdit: () => void;
	readonly onDelete: RemoveButtonProps["onConfirm"];
};

function DetailActions({ name, onEdit, onDelete }: DetailActionsProps) {
	const text = useTexts();
	return (
		<>
			<IconButton aria-label={text("edit", name)} density="compact" onClick={onEdit}>
				<EditIcon />
			</IconButton>
			<RemoveButton name={name} onConfirm={onDelete} />
		</>
	);
}

function Description({ task: { description } }: { readonly task: Task }) {
	const text = useTexts();
	return (
		<section aria-label={text("description")} className={styles.drawerText}>
			<p className={description === "" ? styles.muted : styles.written}>
				{description === "" ? text("noDescription") : description}
			</p>
		</section>
	);
}

function TaskProperties({ task }: { readonly task: Task }) {
	const text = useTexts();
	const { projects } = useHub();
	const { projectId, priority, tags, sessionId, createdAtMs, updatedAtMs } = task;
	const project = projects.find((candidate) => candidate.projectId === projectId);
	return (
		<dl aria-label={text("properties")} className={styles.properties}>
			<Property name={text("columnField")}>
				<ColumnChoice task={task} />
			</Property>
			<Property name={text("priorityField")}>
				<PriorityChip priority={priority} />
			</Property>
			{project === undefined ? null : (
				<Property name={text("projectField")}>
					<HubLink route={{ view: "project", projectId, tab: "tasks" }}>
						<ProjectBadge project={project} />
					</HubLink>
				</Property>
			)}
			<Property name={text("schedule")}>
				<Schedule task={task} />
			</Property>
			<Property name={text("tags")}>
				{tags.length === 0 ? <span className={styles.muted}>{text("noTags")}</span> : null}
				{tags.map((tag) => (
					<Chip.Root density="compact" key={tag} variant="soft">
						<Chip.Label>{tag}</Chip.Label>
					</Chip.Root>
				))}
			</Property>
			{sessionId === null ? null : (
				<Property name={text("sessionField")}>
					<SessionLink sessionId={sessionId} />
				</Property>
			)}
			<Property name={text("createdAt")}>{text("moment", createdAtMs)}</Property>
			<Property name={text("updatedAt")}>{text("moment", updatedAtMs)}</Property>
		</dl>
	);
}

/** The task's column; picking another moves it there at once. */
function ColumnChoice({ task: { taskId, column } }: { readonly task: Task }) {
	const text = useTexts();
	const { hub } = useHub();
	const action = useAction();
	return (
		<Stack align="start" gap="xSmall">
			<Choice
				disabled={action.pending}
				label={text("columnField")}
				onPick={(next) => void action.run((context) => hub.updateTask({ taskId, column: next }, context))}
				options={optionsOf(TASK_COLUMNS, (choice) => text("column", choice))}
				quiet
				value={column}
			/>
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</Stack>
	);
}

function Property({ name, children }: { readonly name: string; readonly children: ReactNode }) {
	return (
		<div>
			<dt>{name}</dt>
			<dd className={styles.line}>{children}</dd>
		</div>
	);
}

function Schedule({ task }: { readonly task: Task }) {
	const text = useTexts();
	const { startDate, dueDate } = task;
	if (startDate === null && dueDate === null) return <span className={styles.muted}>{text("noSchedule")}</span>;
	const days = dueDate === null ? `${startDate} –` : text("range", startDate ?? dueDate, dueDate);
	const isOverdue = isTaskOverdue(task, localDay(new Date()));
	return <span className={isOverdue ? styles.late : undefined}>{days}</span>;
}
