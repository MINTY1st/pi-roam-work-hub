// The projects, and one project: its head, and the part of it the address names.

import {
	Button,
	Card,
	Chip,
	CopyButton,
	Form,
	Heading,
	IconButton,
	Meter,
	Search,
	SegmentedControl,
	Stack,
	Text,
} from "@earendil-works/elanor-react";
import { type Action, AddIcon, EditIcon, ErrorLine, navigate, useAction } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useState } from "react";
import type { ProjectId } from "../contract.ts";
import { projectProgressOf, projectsByStatus } from "../domain/board-logic.ts";
import { projectBrief } from "../domain/domain.ts";
import { LIMITS, PROJECT_STATUSES, type Project, type ProjectStatus } from "../own.ts";
import { AdrView } from "./adr-view.tsx";
import { BoardView } from "./board-view.tsx";
import { RunsOf } from "./devflow-view.tsx";
import {
	BriefIdChip,
	Choice,
	EmptyHub,
	FormFoot,
	HandoffButton,
	HubLink,
	hubPath,
	optionsOf,
	ProjectBadge,
	RemoveButton,
	TextField,
	useHub,
	useTexts,
} from "./hub-kit.tsx";
import { KnowledgeView } from "./knowledge-view.tsx";
import styles from "./work-hub.module.css";
import { PROJECT_TABS, type ProjectTab } from "./work-hub-route.ts";

const PROJECT_TONES = { active: "positive", paused: "warning", completed: "neutral", archived: "neutral" } as const;

function ProjectChip({ status }: { readonly status: ProjectStatus }) {
	const text = useTexts();
	return (
		<Chip.Root semantic={PROJECT_TONES[status]} variant="soft">
			<Chip.Label>{text("projectStatus", status)}</Chip.Label>
		</Chip.Root>
	);
}

type ProjectCardProps = {
	readonly project: Project;
	/** What the place adds at its end. */
	readonly children?: ReactNode;
};

/** A project's row: what it is, how far it is, and where to go on. Its first link is its own page. */
export function ProjectCard({ project, children }: ProjectCardProps) {
	const text = useTexts();
	const { projectId, briefId, summary, status, updatedAtMs } = project;
	return (
		<Card className={`${styles.surfaceCard} ${styles.projectRow}`} data-hub-project={projectId} render={<li />}>
			<div className={styles.projectCell}>
				<div className={styles.line}>
					<HubLink route={{ view: "project", projectId, tab: "knowledge" }}>
						<ProjectBadge project={project} />
					</HubLink>
					<ProjectChip status={status} />
					<BriefIdChip briefId={briefId} />
				</div>
				{summary === "" ? null : <Text className={styles.clamp2}>{summary}</Text>}
			</div>
			<ProjectNumbers project={project} />
			<div className={styles.projectCell}>
				<span className={styles.muted}>
					{text("updatedAt")} {text("moment", updatedAtMs)}
				</span>
				<div className={styles.line}>
					{(["tasks", "devflow"] as const).map((tab) => (
						<HubLink key={tab} route={{ view: "project", projectId, tab }}>
							{text("tab", tab)}
						</HubLink>
					))}
				</div>
			</div>
			{children}
		</Card>
	);
}

function ProjectNumbers({ project: { projectId, specs, adrs } }: { readonly project: Project }) {
	const text = useTexts();
	const { tasks, devflows } = useHub();
	const { done, open, total, percent } = projectProgressOf(tasks, projectId);
	const approvals = devflows.filter(
		(run) => run.projectId === projectId && run.gateStatus === "awaiting_approval",
	).length;
	return (
		<div className={styles.projectCell}>
			<span className={styles.muted}>{text("projectCounts", specs.length, adrs.length, open)}</span>
			{total === 0 ? null : (
				<Meter.Root data-hub-progress={percent} getAriaValueText={() => `${percent}%`} max={total} value={done}>
					<Meter.Label>{text("progressLabel", done, total)}</Meter.Label>
					<Meter.Track>
						<Meter.Indicator />
					</Meter.Track>
				</Meter.Root>
			)}
			{approvals === 0 ? null : (
				<div>
					<Chip.Root density="compact" semantic="warning" variant="soft">
						<Chip.Label>{text("projectApprovals", approvals)}</Chip.Label>
					</Chip.Root>
				</div>
			)}
		</div>
	);
}

const FILTERS = ["all", ...PROJECT_STATUSES] as const;
type Filter = (typeof FILTERS)[number];

/** Every project, those under way first. */
export function ProjectsView() {
	const text = useTexts();
	const { projects } = useHub();
	const [adding, setAdding] = useState(false);
	return (
		<Stack align="stretch" gap="large">
			<Stack align="center" direction="row" gap="auto" wrap="wrap">
				<Heading level={1} size={3}>
					{text("projects")}
				</Heading>
				<Stack direction="row" gap="small" wrap="wrap">
					{projects.length === 0 ? null : <HandoffButton />}
					<Button density="compact" iconStart={<AddIcon />} onClick={() => setAdding(true)}>
						{text("newProject")}
					</Button>
				</Stack>
			</Stack>
			{adding ? <ProjectForm onClose={() => setAdding(false)} /> : null}
			{projects.length === 0 && !adding ? <EmptyHub /> : null}
			{projects.length === 0 ? null : <ProjectDirectory projects={projects} />}
		</Stack>
	);
}

/** The projects as a list, which words and a status narrow. */
function ProjectDirectory({ projects }: { readonly projects: readonly Project[] }) {
	const text = useTexts();
	const [filter, setFilter] = useState<Filter>("all");
	const [words, setWords] = useState("");
	const wanted = words.trim().toLocaleLowerCase();
	const shown = projectsByStatus(projects).filter(
		({ status, title, summary, briefId }) =>
			(filter === "all" || status === filter) &&
			[title, summary, briefId ?? ""].join("\n").toLocaleLowerCase().includes(wanted),
	);
	return (
		<>
			<div className={styles.toolbar}>
				<Search
					aria-label={text("searchProjects")}
					onChange={(event) => setWords(event.currentTarget.value)}
					placeholder={text("searchProjects")}
					value={words}
				/>
				<div className={styles.scrollRow}>
					<SegmentedControl.Root<Filter>
						aria-label={text("projectFilter")}
						onValueChange={([next]) => {
							if (next !== undefined) setFilter(next);
						}}
						value={[filter]}
					>
						{FILTERS.map((name) => (
							<SegmentedControl.Item key={name} value={name}>
								{name === "all" ? text("all") : text("projectStatus", name)}
							</SegmentedControl.Item>
						))}
					</SegmentedControl.Root>
				</div>
			</div>
			{shown.length === 0 ? <Text>{text("noMatchingProjects")}</Text> : null}
			<ProjectList projects={shown} />
		</>
	);
}

function ProjectList({ projects }: { readonly projects: readonly Project[] }) {
	return (
		<ul className={styles.plainList}>
			{projects.map((project) => (
				<ProjectCard key={project.projectId} project={project} />
			))}
		</ul>
	);
}

/** Makes a project, or with `project` changes it. */
function ProjectForm({ project, onClose }: { readonly project?: Project; readonly onClose: () => void }) {
	const text = useTexts();
	const { hub } = useHub();
	const action = useAction();
	const [title, setTitle] = useState(project?.title ?? "");
	const [summary, setSummary] = useState(project?.summary ?? "");
	const [background, setBackground] = useState(project?.background ?? "");
	const submit = async () => {
		const fields = { title: title.trim(), summary, background };
		if (project === undefined) {
			const made = await action.run((context) => hub.createProject(fields, context));
			if (made.kind === "done")
				navigate(hubPath({ view: "project", projectId: made.value.projectId, tab: "knowledge" }));
			return;
		}
		const { projectId } = project;
		const changed = await action.run((context) => hub.updateProject({ projectId, ...fields }, context));
		if (changed.kind === "done") onClose();
	};
	return (
		<Card className={styles.surfaceCard}>
			<Form
				aria-label={text(project === undefined ? "newProject" : "editProject")}
				onFormSubmit={() => void submit()}
			>
				<Stack align="stretch" gap="medium">
					<TextField label={text("titleField")} max={LIMITS.title} onChange={setTitle} required value={title} />
					<TextField label={text("summaryField")} max={LIMITS.summary} onChange={setSummary} value={summary} />
					<TextField
						label={text("background")}
						max={LIMITS.background}
						onChange={setBackground}
						rows={6}
						value={background}
					/>
					<FormFoot act={text("save")} action={action} disabled={title.trim() === ""} onCancel={onClose} />
				</Stack>
			</Form>
		</Card>
	);
}

type ProjectViewProps = { readonly projectId: ProjectId; readonly tab: ProjectTab };

export function ProjectView({ projectId, tab }: ProjectViewProps) {
	const text = useTexts();
	const project = useHub().projects.find((candidate) => candidate.projectId === projectId);
	if (project === undefined) return <Text>{text("gone")}</Text>;
	return (
		<Stack align="stretch" gap="large">
			<ProjectHead project={project} />
			<nav aria-label={text("projectTabs")} className={styles.tabs}>
				{PROJECT_TABS.map((name) => (
					<HubLink current={name === tab} key={name} route={{ view: "project", projectId, tab: name }}>
						{text("tab", name)}
					</HubLink>
				))}
			</nav>
			<ProjectPart project={project} tab={tab} />
		</Stack>
	);
}

function ProjectPart({ project, tab }: { readonly project: Project; readonly tab: ProjectTab }) {
	switch (tab) {
		case "knowledge":
			return <KnowledgeView project={project} />;
		case "adr":
			return <AdrView project={project} />;
		case "tasks":
			return <BoardView projectId={project.projectId} />;
		case "devflow":
			return <RunsOf projectId={project.projectId} />;
	}
}

function ProjectHead({ project }: { readonly project: Project }) {
	const action = useAction();
	const [editing, setEditing] = useState(false);
	const { briefId, title, summary, status } = project;
	if (editing) return <ProjectForm onClose={() => setEditing(false)} project={project} />;
	return (
		<Stack align="stretch" gap="small">
			<Stack align="center" direction="row" gap="auto" wrap="wrap">
				<Stack align="center" direction="row" gap="small" wrap="wrap">
					<Heading level={1} size={3}>
						{title}
					</Heading>
					<ProjectChip status={status} />
					<BriefIdChip briefId={briefId} />
				</Stack>
				<ProjectActions action={action} onEdit={() => setEditing(true)} project={project} />
			</Stack>
			{summary === "" ? null : <Text>{summary}</Text>}
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</Stack>
	);
}

type ProjectActionsProps = { readonly project: Project; readonly action: Action; readonly onEdit: () => void };

function ProjectActions({ project, action, onEdit }: ProjectActionsProps) {
	const text = useTexts();
	const { hub } = useHub();
	const { projectId, title, status } = project;
	return (
		<Stack align="center" direction="row" gap="small" wrap="wrap">
			<CopyButton
				copiedLabel={text("copied")}
				density="compact"
				errorLabel={text("copyFailed")}
				value={projectBrief(project)}
			>
				{text("copyBrief")}
			</CopyButton>
			<Choice
				disabled={action.pending}
				label={text("statusOf", title)}
				onPick={(next) => void action.run((context) => hub.updateProject({ projectId, status: next }, context))}
				options={optionsOf(PROJECT_STATUSES, (value) => text("projectStatus", value))}
				quiet
				value={status}
			/>
			<IconButton aria-label={text("editProject")} density="compact" onClick={onEdit}>
				<EditIcon />
			</IconButton>
			<RemoveButton
				name={title}
				onConfirm={async (context) => {
					await hub.deleteProject({ projectId }, context);
					navigate(hubPath({ view: "projects" }));
				}}
				warning={text("removeProjectWarning", title)}
			/>
		</Stack>
	);
}
