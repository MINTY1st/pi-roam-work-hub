// The tasks: a Kanban board of four columns, or a time line. On a phone, one column at a time.

import { Button, Heading, Search, SegmentedControl, Stack, Text } from "@earendil-works/elanor-react";
import { AddIcon, navigate, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useState } from "react";
import type { ProjectId, TaskId } from "../contract.ts";
import { issueKeysOf } from "../domain/board-logic.ts";
import { TASK_COLUMNS, TASK_PRIORITIES, type Task, type TaskColumn, type TaskPriority } from "../own.ts";
import { TaskDetailDrawer, useDetail } from "./detail-drawer.tsx";
import { Choice, hubPath, optionsOf, useHub, useTexts } from "./hub-kit.tsx";
import { TaskCard, TaskForm } from "./task-card.tsx";
import { TimelineView } from "./timeline-view.tsx";
import styles from "./work-hub.module.css";

type Mode = "board" | "timeline";
type Filters = {
	readonly projectId: ProjectId | "all";
	readonly priority: TaskPriority | "all";
	readonly words: string;
};

const NO_FILTERS: Filters = { projectId: "all", priority: "all", words: "" };

function matching(tasks: readonly Task[], { projectId, priority, words }: Filters): Task[] {
	const wanted = words.trim().toLocaleLowerCase();
	return tasks.filter(
		(task) =>
			(projectId === "all" || task.projectId === projectId) &&
			(priority === "all" || task.priority === priority) &&
			[task.title, task.description, ...task.tags].join("\n").toLocaleLowerCase().includes(wanted),
	);
}

type BoardViewProps = {
	readonly mode: Mode;
	/** Only this project's tasks, inside its own page. */
	readonly projectId?: ProjectId;
};

export function BoardView({ mode, projectId }: BoardViewProps) {
	const text = useTexts();
	const { tasks, projects } = useHub();
	const [filters, setFilters] = useState(NO_FILTERS);
	const [adding, setAdding] = useState(false);
	const shown = matching(tasks, projectId === undefined ? filters : { ...filters, projectId });
	return (
		<Stack align="stretch" gap="large">
			{projectId === undefined ? <ModeSwitch mode={mode} /> : null}
			<div className={styles.toolbar}>
				<FilterFields filters={filters} fixed={projectId !== undefined} onChange={setFilters} />
				<Button
					density="compact"
					disabled={projects.length === 0}
					iconStart={<AddIcon />}
					onClick={() => setAdding(true)}
				>
					{text("newTask")}
				</Button>
			</div>
			{projects.length === 0 ? <Text>{text("needsProject")}</Text> : null}
			{adding ? <TaskForm onClose={() => setAdding(false)} projectId={projectId} /> : null}
			{mode === "board" ? (
				<Board showsProject={projectId === undefined} tasks={shown} />
			) : (
				<TimelineView tasks={shown} />
			)}
		</Stack>
	);
}

type BoardProps = { readonly tasks: readonly Task[]; readonly showsProject: boolean };

/** The tasks' cards, and the details of the one that was pressed. */
function Board({ tasks, showsProject }: BoardProps) {
	const { tasks: everyTask, projects } = useHub();
	const detail = useDetail<TaskId>();
	const issueKeys = issueKeysOf(everyTask, projects);
	const cardOf = (task: Task) => (
		<TaskCard
			issueKey={issueKeys.get(task.taskId)}
			key={task.taskId}
			onOpen={() => detail.show(task.taskId)}
			project={showsProject ? projects.find(({ projectId }) => projectId === task.projectId) : undefined}
			task={task}
		/>
	);
	return (
		<>
			<Columns cardOf={cardOf} tasks={tasks} />
			<TaskDetailDrawer detail={detail} issueKeys={issueKeys} />
		</>
	);
}

function ModeSwitch({ mode }: { readonly mode: Mode }) {
	const text = useTexts();
	return (
		<Stack align="center" direction="row" gap="auto" wrap="wrap">
			<Heading level={1} size={3}>
				{text("boardAndTimeline")}
			</Heading>
			<SegmentedControl.Root<Mode>
				aria-label={text("view")}
				onValueChange={([view]) => {
					if (view !== undefined) navigate(hubPath({ view }));
				}}
				value={[mode]}
			>
				<SegmentedControl.Item value="board">{text("board")}</SegmentedControl.Item>
				<SegmentedControl.Item value="timeline">{text("timeline")}</SegmentedControl.Item>
			</SegmentedControl.Root>
		</Stack>
	);
}

type FilterFieldsProps = {
	readonly filters: Filters;
	readonly fixed: boolean;
	readonly onChange: (filters: Filters) => void;
};

function FilterFields({ filters, fixed, onChange }: FilterFieldsProps) {
	const text = useTexts();
	const { projects } = useHub();
	const { projectId, priority, words } = filters;
	return (
		<>
			<Search
				aria-label={text("search")}
				onChange={(event) => onChange({ ...filters, words: event.currentTarget.value })}
				placeholder={text("search")}
				value={words}
			/>
			{fixed ? null : (
				<Choice<ProjectId | "all">
					label={text("projectField")}
					onPick={(next) => onChange({ ...filters, projectId: next })}
					options={[
						{ value: "all", label: text("allProjects") },
						...projects.map((project) => ({ value: project.projectId, label: project.title })),
					]}
					quiet
					value={projectId}
				/>
			)}
			<Choice<TaskPriority | "all">
				label={text("priorityField")}
				onPick={(next) => onChange({ ...filters, priority: next })}
				options={[
					{ value: "all", label: text("allPriorities") },
					...optionsOf(TASK_PRIORITIES, (value) => text("priority", value)),
				]}
				quiet
				value={priority}
			/>
		</>
	);
}

type CardOf = (task: Task) => ReactNode;
type ColumnsProps = { readonly tasks: readonly Task[]; readonly cardOf: CardOf };

function Columns({ tasks, cardOf }: ColumnsProps) {
	const text = useTexts();
	const narrow = useNarrowViewport();
	const [chosen, setChosen] = useState<TaskColumn>("in_progress");
	const inColumn = (column: TaskColumn) =>
		tasks.filter((task) => task.column === column).toSorted((left, right) => left.order - right.order);
	if (!narrow)
		return (
			<div className={styles.board}>
				{TASK_COLUMNS.map((column) => (
					<Column cardOf={cardOf} column={column} key={column} tasks={inColumn(column)} />
				))}
			</div>
		);
	return (
		<Stack align="stretch" gap="medium">
			<div className={styles.scrollRow}>
				<SegmentedControl.Root<TaskColumn>
					aria-label={text("columnField")}
					onValueChange={([next]) => {
						if (next !== undefined) setChosen(next);
					}}
					value={[chosen]}
				>
					{TASK_COLUMNS.map((column) => (
						<SegmentedControl.Item key={column} value={column}>
							{text("columnCount", column, inColumn(column).length)}
						</SegmentedControl.Item>
					))}
				</SegmentedControl.Root>
			</div>
			<Column cardOf={cardOf} column={chosen} tasks={inColumn(chosen)} />
		</Stack>
	);
}

function Column({ column, tasks, cardOf }: ColumnsProps & { readonly column: TaskColumn }) {
	const text = useTexts();
	return (
		<section aria-label={text("column", column)} className={styles.column} data-hub-column={column}>
			<Heading level={2} size={5}>
				{text("columnCount", column, tasks.length)}
			</Heading>
			{tasks.length === 0 ? <Text className={styles.muted}>{text("noTasks")}</Text> : null}
			<ul className={styles.plainList}>{tasks.map(cardOf)}</ul>
		</section>
	);
}
