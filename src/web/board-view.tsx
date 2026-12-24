// The tasks: a Kanban board of four columns, a lane for each project. On a phone, one column at a time.

import { Button, Card, Heading, IconButton, Search, SegmentedControl, Stack, Text } from "@earendil-works/elanor-react";
import {
	AddIcon,
	ChevronRightIcon,
	ExpandMoreIcon,
	useCommand,
	useNarrowViewport,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, type RefObject, useEffect, useRef, useState } from "react";
import type { ProjectId, TaskId } from "../contract.ts";
import {
	type BoardDisplay,
	type BoardLayout,
	shownColumns,
	sortedTasks,
	type TaskSort,
} from "../domain/board-display.ts";
import { groupTasksByProject, issueKeysOf, type ProjectSwimlane } from "../domain/board-logic.ts";
import { TASK_COLUMNS, TASK_PRIORITIES, type Task, type TaskColumn, type TaskPriority } from "../own.ts";
import { FocusSearch, NewTask, ToggleBoardView } from "./board-commands.ts";
import { DisplayMenu, ViewSwitch } from "./board-display.tsx";
import extras from "./board-extras.module.css";
import { BoardMovesContext, BoardOutcome, DragChip, useBoardMoves, useDropMark } from "./board-moves.tsx";
import { BoardDisplaySlot, BoardViewSlot } from "./board-prefs.ts";
import { ShortcutsButton } from "./board-shortcuts.tsx";
import { TaskDetailDrawer, useDetail } from "./detail-drawer.tsx";
import {
	BriefIdChip,
	Choice,
	EmptyHub,
	HandoffButton,
	HubLink,
	optionsOf,
	ProjectBadge,
	useHub,
	useTexts,
} from "./hub-kit.tsx";
import { TaskCard, TaskForm } from "./task-card.tsx";
import { type LayoutProps, ListGroups, TaskRow } from "./task-list.tsx";
import styles from "./work-hub.module.css";

type Grouping = "flat" | "project";
type Filters = {
	readonly projectId: ProjectId | "all";
	readonly priority: TaskPriority | "all";
	readonly words: string;
};

const NO_FILTERS: Filters = { projectId: "all", priority: "all", words: "" };

const isFiltering = ({ projectId, priority, words }: Filters) =>
	projectId !== "all" || priority !== "all" || words.trim() !== "";

function matching(tasks: readonly Task[], { projectId, priority, words }: Filters): Task[] {
	const wanted = words.trim().toLocaleLowerCase();
	return tasks.filter(
		(task) =>
			(projectId === "all" || task.projectId === projectId) &&
			(priority === "all" || task.priority === priority) &&
			[task.title, task.description, ...task.tags].join("\n").toLocaleLowerCase().includes(wanted),
	);
}

/** Every task, or with `projectId` only that project's, inside its own page. */
export function BoardView({ projectId }: { readonly projectId?: ProjectId }) {
	const text = useTexts();
	const { projects } = useHub();
	if (projectId !== undefined) return <TaskBoard projectId={projectId} />;
	return (
		<Stack align="stretch" gap="large">
			<Heading level={1} size={3}>
				{text("board")}
			</Heading>
			{projects.length === 0 ? (
				<Card className={styles.surfaceCard}>
					<EmptyHub />
				</Card>
			) : (
				<>
					<AttentionStrip />
					<TaskBoard />
				</>
			)}
		</Stack>
	);
}

/** That something waits for the owner, and the way there; nothing while nothing does. */
function AttentionStrip() {
	const text = useTexts();
	const { pendingApprovalsCount: approvals, mustFixRunsCount: findings } = useHub().summary;
	if (approvals + findings === 0) return null;
	return (
		<section aria-label={text("needsAttention")} className={styles.attentionStrip} data-hub-attention-strip="">
			<span>{text("attentionStrip", approvals, findings)}</span>
			<HubLink route={{ view: "devflow", runId: null }}>{text("openApprovals")}</HubLink>
		</section>
	);
}

function TaskBoard({ projectId }: { readonly projectId?: ProjectId }) {
	const text = useTexts();
	const { tasks } = useHub();
	const isWhole = projectId === undefined;
	const [filters, setFilters] = useState(NO_FILTERS);
	const [grouping, setGrouping] = useState<Grouping>(isWhole ? "project" : "flat");
	const [view, setView] = usePageSlot(BoardViewSlot);
	const [display, setDisplay] = usePageSlot(BoardDisplaySlot);
	const [adding, setAdding] = useState(false);
	const shown = matching(tasks, isWhole ? filters : { ...filters, projectId });
	useCommand(ToggleBoardView, () => setView(view === "board" ? "list" : "board"));
	const { search, form } = useToolbarKeys(adding, () => setAdding(true));
	return (
		<Stack align="stretch" gap="large">
			<div className={styles.toolbar}>
				<FilterFields filters={filters} fixed={!isWhole} onChange={setFilters} search={search} />
				<ViewSwitch onChange={setView} view={view} />
				{isWhole ? <GroupSwitch grouping={grouping} onChange={setGrouping} /> : null}
				<DisplayMenu display={display} onChange={setDisplay} />
				{isWhole ? <HandoffButton /> : null}
				<Button density="compact" iconStart={<AddIcon />} onClick={() => setAdding(true)}>
					{text("newTask")}
				</Button>
				<ShortcutsButton />
			</div>
			{adding ? (
				<div ref={form}>
					<TaskForm onClose={() => setAdding(false)} projectId={projectId} />
				</div>
			) : null}
			<Board display={display} grouping={grouping} showsProject={isWhole} tasks={shown} view={view} />
		</Stack>
	);
}

/** Search and New task from the keyboard. A form opened with a press of its button leaves the focus where it was. */
function useToolbarKeys(adding: boolean, add: () => void) {
	const search = useRef<HTMLInputElement>(null);
	const form = useRef<HTMLDivElement>(null);
	const [asked, setAsked] = useState(0);
	useCommand(FocusSearch, () => {
		search.current?.focus();
		search.current?.select();
	});
	useCommand(NewTask, () => {
		add();
		setAsked(asked + 1);
	});
	const latest = useRef(asked);
	useEffect(() => {
		if (!adding || latest.current === asked) return;
		latest.current = asked;
		form.current?.querySelector<HTMLInputElement>("input[required]")?.focus();
	}, [adding, asked]);
	return { search, form };
}

type BoardProps = {
	readonly tasks: readonly Task[];
	readonly showsProject: boolean;
	readonly grouping: Grouping;
	readonly view: BoardLayout;
	readonly display: BoardDisplay;
};

/** The tasks' cards, and the details of the one that was pressed. */
function Board({ tasks, showsProject, grouping, view, display }: BoardProps) {
	const narrow = useNarrowViewport();
	const [chosen, setChosen] = useState<TaskColumn>("in_progress");
	const { tasks: everyTask, projects } = useHub();
	const detail = useDetail<TaskId>();
	const issueKeys = issueKeysOf(everyTask, projects);
	const { root, moves, chip, ...outcome } = useBoardMoves();
	const TaskItem = view === "list" ? TaskRow : TaskCard;
	const cardOf = (task: Task) => (
		<TaskItem
			display={display}
			issueKey={issueKeys.get(task.taskId)}
			key={task.taskId}
			onOpen={() => detail.show(task.taskId)}
			project={
				showsProject && grouping === "flat"
					? projects.find(({ projectId }) => projectId === task.projectId)
					: undefined
			}
			task={task}
		/>
	);
	const { hidesEmptyColumns, sort } = display;
	// Columns side by side stay in line over the lanes; a list needs no such thing.
	const columnsOf = (own: readonly Task[]) =>
		narrow
			? [chosen]
			: shownColumns(TASK_COLUMNS, view === "list" ? own : tasks, hidesEmptyColumns, moves.dragging !== null);
	const Layout = view === "list" ? ListGroups : Columns;
	const sorted = (own: readonly Task[], column: TaskColumn) => inColumn(own, column, sort);
	const layout = { cardOf, columnsOf, inColumn: sorted, tasks };
	return (
		<>
			<BoardMovesContext value={moves}>
				<div {...root}>
					<Stack align="stretch" gap="medium">
						<BoardOutcome {...outcome} />
						{narrow ? <ColumnSwitch chosen={chosen} onChoose={setChosen} tasks={tasks} /> : null}
						{grouping === "project" ? <Swimlanes {...layout} Layout={Layout} /> : <Layout {...layout} />}
					</Stack>
					<DragChip chip={chip} issueKeys={issueKeys} />
				</div>
			</BoardMovesContext>
			<TaskDetailDrawer detail={detail} issueKeys={issueKeys} />
		</>
	);
}

type GroupSwitchProps = { readonly grouping: Grouping; readonly onChange: (grouping: Grouping) => void };

function GroupSwitch({ grouping, onChange }: GroupSwitchProps) {
	const text = useTexts();
	return (
		<Stack align="center" direction="row" gap="xSmall">
			<span aria-hidden="true" className={styles.muted}>
				{text("groupBy")}
			</span>
			<SegmentedControl.Root<Grouping>
				aria-label={text("groupBy")}
				onValueChange={([next]) => {
					if (next !== undefined) onChange(next);
				}}
				value={[grouping]}
			>
				<SegmentedControl.Item value="flat">{text("groupFlat")}</SegmentedControl.Item>
				<SegmentedControl.Item value="project">{text("groupProject")}</SegmentedControl.Item>
			</SegmentedControl.Root>
		</Stack>
	);
}

type FilterFieldsProps = {
	readonly filters: Filters;
	readonly fixed: boolean;
	readonly onChange: (filters: Filters) => void;
	readonly search: RefObject<HTMLInputElement | null>;
};

function FilterFields({ filters, fixed, onChange, search }: FilterFieldsProps) {
	const text = useTexts();
	const { projects } = useHub();
	const { projectId, priority, words } = filters;
	return (
		<>
			<Search
				aria-label={text("search")}
				onChange={(event) => onChange({ ...filters, words: event.currentTarget.value })}
				placeholder={text("search")}
				ref={search}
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
			{isFiltering(filters) ? (
				<Button density="compact" hierarchy="tertiary" onClick={() => onChange(NO_FILTERS)}>
					{text("clearFilters")}
				</Button>
			) : null}
		</>
	);
}

export const inColumn = (tasks: readonly Task[], column: TaskColumn, sort: TaskSort = "manual") =>
	sortedTasks(
		tasks.filter((task) => task.column === column),
		sort,
	);

function Columns({ tasks, columnsOf, inColumn, cardOf, lane }: LayoutProps) {
	return (
		<div className={styles.board}>
			{columnsOf(tasks).map((column) => (
				<Column cardOf={cardOf} column={column} key={column} lane={lane} tasks={inColumn(tasks, column)} />
			))}
		</div>
	);
}

/** The layout once for each project that has any of the tasks. */
type LanesProps = LayoutProps & { readonly Layout: ComponentType<LayoutProps> };

function Swimlanes({ tasks, ...board }: LanesProps) {
	const text = useTexts();
	const { projects } = useHub();
	const lanes = groupTasksByProject(tasks, projects);
	if (lanes.length === 0) return <Text className={styles.muted}>{text("noTasks")}</Text>;
	return lanes.map((lane) => <Swimlane {...board} key={lane.project.projectId} {...lane} />);
}

function Swimlane({ project, tasks, Layout, ...board }: LanesProps & ProjectSwimlane) {
	const text = useTexts();
	const [isCollapsed, setIsCollapsed] = useState(false);
	const { projectId, title, briefId } = project;
	return (
		<section aria-label={title} className={styles.swimlane} data-hub-swimlane={projectId}>
			<div className={styles.line}>
				<IconButton
					aria-expanded={!isCollapsed}
					aria-label={text(isCollapsed ? "expandLane" : "collapseLane", title)}
					density="compact"
					onClick={() => setIsCollapsed(!isCollapsed)}
				>
					{isCollapsed ? <ChevronRightIcon /> : <ExpandMoreIcon />}
				</IconButton>
				<Heading level={2} size={5}>
					<HubLink route={{ view: "project", projectId, tab: "tasks" }}>
						<ProjectBadge project={project} />
					</HubLink>
				</Heading>
				<BriefIdChip briefId={briefId} />
				<span className={styles.muted}>{text("taskCount", tasks.length)}</span>
			</div>
			{isCollapsed ? null : <Layout {...board} lane={projectId} tasks={tasks} />}
		</section>
	);
}

type ColumnSwitchProps = {
	readonly tasks: readonly Task[];
	readonly chosen: TaskColumn;
	readonly onChoose: (column: TaskColumn) => void;
};

/** Picks the one column that a narrow place shows. */
export function ColumnSwitch({ tasks, chosen, onChoose }: ColumnSwitchProps) {
	const text = useTexts();
	return (
		<div className={styles.scrollRow}>
			<SegmentedControl.Root<TaskColumn>
				aria-label={text("columnField")}
				onValueChange={([next]) => {
					if (next !== undefined) onChoose(next);
				}}
				value={[chosen]}
			>
				{TASK_COLUMNS.map((column) => (
					<SegmentedControl.Item key={column} value={column}>
						{text("columnCount", column, inColumn(tasks, column).length)}
					</SegmentedControl.Item>
				))}
			</SegmentedControl.Root>
		</div>
	);
}

type ColumnProps = Pick<LayoutProps, "tasks" | "cardOf" | "lane"> & { readonly column: TaskColumn };

export function Column({ column, tasks, cardOf, lane }: ColumnProps) {
	const text = useTexts();
	const drop = useDropMark(column, lane);
	return (
		<section
			aria-label={text("column", column)}
			className={`${styles.column} ${extras.dropColumn}`}
			data-hub-column={column}
			data-hub-drop={drop}
		>
			<Heading level={2} size={5}>
				<span aria-hidden="true" className={styles.columnMark} />
				{text("columnCount", column, tasks.length)}
			</Heading>
			{tasks.length === 0 ? <Text className={styles.muted}>{text("noTasks")}</Text> : null}
			<ul className={styles.plainList}>{tasks.map(cardOf)}</ul>
		</section>
	);
}
