// The projects, and one project: its head, and the part of it the address names.

import { Button, Card, Chip, CopyButton, Form, Heading, IconButton, Stack, Text } from "@earendil-works/elanor-react";
import { type Action, AddIcon, EditIcon, ErrorLine, navigate, useAction } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { ProjectId } from "../contract.ts";
import { projectBrief } from "../domain/domain.ts";
import { LIMITS, PROJECT_STATUSES, type Project, type ProjectStatus } from "../own.ts";
import { AdrView } from "./adr-view.tsx";
import { BoardView } from "./board-view.tsx";
import { RunsOf } from "./devflow-view.tsx";
import { DiagramView } from "./diagram-view.tsx";
import {
	Choice,
	EmptyHub,
	FormFoot,
	HubLink,
	hubPath,
	optionsOf,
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

/** The ID of the brief a project came from; nothing for a project without one. */
function BriefIdChip({ briefId }: Pick<Project, "briefId">) {
	const text = useTexts();
	if (briefId === null) return null;
	return (
		<Chip.Root data-hub-brief-id={briefId} variant="soft">
			<Chip.Label>{text("briefIdLabel", briefId)}</Chip.Label>
		</Chip.Root>
	);
}

export function ProjectCard({ project }: { readonly project: Project }) {
	const text = useTexts();
	const { tasks } = useHub();
	const { projectId, briefId, title, summary, status, specs, adrs } = project;
	const open = tasks.filter((task) => task.projectId === projectId && task.column !== "done").length;
	return (
		<Card render={<li />}>
			<Stack gap="small">
				<Stack align="center" direction="row" gap="small" wrap="wrap">
					<HubLink route={{ view: "project", projectId, tab: "knowledge" }}>{title}</HubLink>
					<ProjectChip status={status} />
					<BriefIdChip briefId={briefId} />
				</Stack>
				{summary === "" ? null : <Text>{summary}</Text>}
				<Text className={styles.muted}>{text("projectCounts", specs.length, adrs.length, open)}</Text>
			</Stack>
		</Card>
	);
}

/** Every project, those under way first. */
export function ProjectsView() {
	const text = useTexts();
	const { projects } = useHub();
	const [adding, setAdding] = useState(false);
	const sorted = PROJECT_STATUSES.flatMap((status) => projects.filter((project) => project.status === status));
	return (
		<Stack align="stretch" gap="large">
			<Stack align="center" direction="row" gap="auto" wrap="wrap">
				<Heading level={1} size={3}>
					{text("projects")}
				</Heading>
				<Button density="compact" iconStart={<AddIcon />} onClick={() => setAdding(true)}>
					{text("newProject")}
				</Button>
			</Stack>
			{adding ? <ProjectForm onClose={() => setAdding(false)} /> : null}
			{projects.length === 0 && !adding ? <EmptyHub /> : null}
			<ul className={styles.cards}>
				{sorted.map((project) => (
					<ProjectCard key={project.projectId} project={project} />
				))}
			</ul>
		</Stack>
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
		<Card>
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
		case "diagram":
			return <DiagramView project={project} />;
		case "tasks":
			return <BoardView mode="board" projectId={project.projectId} />;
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
