// The pipeline runs: those that need the owner first, each with its stages, its checks and the owner's gate.

import {
	Button,
	ButtonLink,
	Card,
	Chip,
	CopyButton,
	Form,
	Heading,
	Meter,
	Stack,
	Text,
} from "@earendil-works/elanor-react";
import { AddIcon, FolderOpenIcon, OpenInNewIcon, useAction } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { ProjectId } from "../contract.ts";
import { defaultSelectedStage } from "../domain/board-logic.ts";
import { runStatus, sortedRuns } from "../domain/devflow-logic.ts";
import { isHttpsUrl } from "../domain/domain.ts";
import { DEFAULT_PIPELINE_PRESET, type DevflowRun, type GateStatus, LIMITS, type StageKey } from "../own.ts";
import { Gate } from "./gate-form.tsx";
import {
	Disclosure,
	FormFoot,
	HubLink,
	isSessionText,
	PresetChoice,
	ProjectBadge,
	ProjectChoice,
	RemoveButton,
	Section,
	SessionField,
	SessionLink,
	TextField,
	useHub,
	useTexts,
} from "./hub-kit.tsx";
import { Stepper } from "./stepper.tsx";
import styles from "./work-hub.module.css";

const GATE_TONES = {
	running: "neutral",
	awaiting_approval: "warning",
	approved: "positive",
	changes_requested: "negative",
	completed: "neutral",
} as const;

const STAGE_TONES = {
	pending: "neutral",
	active: "neutral",
	passed: "positive",
	changes_requested: "negative",
} as const;

export function GateChip({ status }: { readonly status: GateStatus }) {
	const text = useTexts();
	return (
		<Chip.Root semantic={GATE_TONES[status]} variant="soft">
			<Chip.Label>{text("gateStatus", status)}</Chip.Label>
		</Chip.Root>
	);
}

/** Every run, or the one an address names. */
export function DevflowView({ runId }: { readonly runId: string | null }) {
	const text = useTexts();
	const { devflows } = useHub();
	if (runId === null) return <RunLists runs={devflows} />;
	const run = devflows.find((candidate) => candidate.runId === runId);
	return (
		<Stack align="stretch" gap="medium">
			<div>
				<HubLink route={{ view: "devflow", runId: null }}>{text("allRuns")}</HubLink>
			</div>
			{run === undefined ? <Text>{text("gone")}</Text> : <RunCard run={run} />}
		</Stack>
	);
}

export function RunsOf({ projectId }: { readonly projectId: ProjectId }) {
	const { devflows } = useHub();
	return <RunLists projectId={projectId} runs={devflows.filter((run) => run.projectId === projectId)} />;
}

type RunListsProps = { readonly runs: readonly DevflowRun[]; readonly projectId?: ProjectId };

function RunLists({ runs, projectId }: RunListsProps) {
	const text = useTexts();
	const { projects } = useHub();
	const [adding, setAdding] = useState(false);
	const isInProject = projectId !== undefined;
	const { urgent, underWay, completed } = sortedRuns(runs);
	return (
		<Stack align="stretch" gap="large">
			<Stack align="center" direction="row" gap="auto" wrap="wrap">
				<Heading level={isInProject ? 2 : 1} size={3}>
					{isInProject ? text("tab", "devflow") : text("approvalInbox")}
				</Heading>
				<Button
					density="compact"
					disabled={projects.length === 0}
					hierarchy="secondary"
					iconStart={<AddIcon />}
					onClick={() => setAdding(true)}
				>
					{text("newRun")}
				</Button>
			</Stack>
			{adding ? <RunForm onClose={() => setAdding(false)} projectId={projectId} /> : null}
			{runs.length === 0 ? <Text>{text("noRuns")}</Text> : null}
			{urgent.length === 0 ? null : (
				<Section title={text("needsAttention")}>
					<RunCards isInProject={isInProject} runs={urgent} />
				</Section>
			)}
			{underWay.length === 0 ? null : (
				<Section title={text("otherRuns")}>
					<RunCards isInProject={isInProject} runs={underWay} />
				</Section>
			)}
			{completed.length === 0 ? null : (
				<Disclosure label={text("completedRuns", completed.length)}>
					<RunCards isInProject={isInProject} runs={completed} />
				</Disclosure>
			)}
		</Stack>
	);
}

type RunCardsProps = Pick<RunCardProps, "isInProject"> & { readonly runs: readonly DevflowRun[] };

function RunCards({ runs, isInProject }: RunCardsProps) {
	return (
		<div className={styles.runs}>
			{runs.map((run) => (
				<RunCard isInProject={isInProject} key={run.runId} run={run} />
			))}
		</div>
	);
}

type RunCardProps = {
	readonly run: DevflowRun;
	/** On its project's own page, which names the project already. */
	readonly isInProject?: boolean;
};

function RunCard({ run, isInProject = false }: RunCardProps) {
	const { runId, gateStatus, currentStage, title, stages } = run;
	const [picked, setPicked] = useState<{ stage: StageKey; during: StageKey } | null>(null);
	// What was picked counts until the run moves on: then its new stage shows.
	const selected = picked?.during === currentStage ? picked.stage : defaultSelectedStage(run);
	const isUrgent = gateStatus === "awaiting_approval" || gateStatus === "changes_requested";
	const onSelect = (stage: StageKey) => setPicked({ stage, during: currentStage });
	return (
		<Card
			className={`${styles.surfaceCard} ${styles.accentCard}`}
			data-hub-run={runId}
			data-tone={isUrgent ? GATE_TONES[gateStatus] : undefined}
			render={<article aria-label={title} />}
		>
			<Stack align="stretch" gap="medium">
				<RunHead isInProject={isInProject} run={run} />
				<Stepper current={currentStage} onSelect={onSelect} selected={selected} stages={stages} title={title} />
				<StageDetailPane onSelect={onSelect} run={run} selected={selected} />
				<RunChecks run={run} />
				<RunLinks run={run} />
				{gateStatus === "awaiting_approval" ? <Gate key={currentStage} run={run} /> : null}
				<Decisions run={run} />
			</Stack>
		</Card>
	);
}

type StageDetailPaneProps = {
	readonly run: DevflowRun;
	readonly selected: StageKey;
	readonly onSelect: (stage: StageKey) => void;
};

/** What the selected stage's record says, over the card's whole width. */
function StageDetailPane({ run, selected, onSelect }: StageDetailPaneProps) {
	const text = useTexts();
	const { currentStage, gateStatus, stages } = run;
	const shown = stages.find(({ stage }) => stage === selected);
	if (shown === undefined) return null;
	const { stage, status, summary } = shown;
	const isCurrent = stage === currentStage;
	return (
		<section aria-label={text("stage", stage)} className={styles.stageDetailPane} data-hub-stage-pane={stage}>
			<div className={styles.line}>
				<Heading level={3} size={5}>
					{text("stage", stage)}
				</Heading>
				<Chip.Root density="compact" semantic={STAGE_TONES[status]} variant="soft">
					<Chip.Label>{text("stageStatus", status)}</Chip.Label>
				</Chip.Root>
				{isCurrent ? (
					<Chip.Root density="compact" variant="outline">
						<Chip.Label>{text("currentStageTag")}</Chip.Label>
					</Chip.Root>
				) : null}
				{!isCurrent && gateStatus === "awaiting_approval" ? (
					<Button density="compact" hierarchy="tertiary" onClick={() => onSelect(currentStage)}>
						{text("backToWaitingStage")}
					</Button>
				) : null}
			</div>
			{summary === "" ? (
				<p className={styles.muted}>{text("noStageSummary")}</p>
			) : (
				// biome-ignore lint/a11y/noNoninteractiveTabindex: a long record scrolls, and has to with the keyboard too
				<div className={styles.stageDetailSummary} data-hub-step-summary={stage} tabIndex={0}>
					{summary}
				</div>
			)}
		</section>
	);
}

function RunHead({ run, isInProject }: RunCardProps) {
	const text = useTexts();
	const { hub, projects } = useHub();
	const { runId, projectId, title, gateStatus, preset } = run;
	const project = projects.find((candidate) => candidate.projectId === projectId);
	return (
		<Stack align="start" direction="row" gap="auto" wrap="wrap">
			<Stack align="center" direction="row" gap="small" wrap="wrap">
				<HubLink route={{ view: "devflow", runId }}>{title}</HubLink>
				<GateChip status={gateStatus} />
				<Chip.Root data-hub-preset={preset} variant="soft">
					<Chip.Label>{text("preset", preset)}</Chip.Label>
				</Chip.Root>
				{project === undefined || isInProject ? null : (
					<HubLink route={{ view: "project", projectId, tab: "devflow" }}>
						{project.title.trim() === title.trim() ? (
							<span className={styles.iconAndWords}>
								<FolderOpenIcon />
								{text("openProject")}
							</span>
						) : (
							<ProjectBadge project={project} />
						)}
					</HubLink>
				)}
			</Stack>
			<Stack direction="row" gap="xxSmall">
				<CopyButton
					copiedLabel={text("copied")}
					density="compact"
					errorLabel={text("copyFailed")}
					value={runStatus(run, project?.title ?? "")}
				>
					{text("copyStatus")}
				</CopyButton>
				<RemoveButton
					name={title}
					onConfirm={async (context) => {
						await hub.deleteDevflow({ runId }, context);
					}}
				/>
			</Stack>
		</Stack>
	);
}

function RunChecks({ run }: { readonly run: DevflowRun }) {
	const text = useTexts();
	const { testsPassed, testsTotal, mustFixCount } = run;
	return (
		<Stack align="center" direction="row" gap="medium" wrap="wrap">
			<Meter.Root
				className={styles.meter}
				getAriaValueText={() => text("testCount", testsPassed, testsTotal)}
				max={Math.max(testsTotal, 1)}
				semantic={testsPassed < testsTotal ? "warning" : "neutral"}
				value={testsPassed}
			>
				<Stack align="center" direction="row" gap="auto">
					<Meter.Label>{text("tests")}</Meter.Label>
					<Meter.Value>{() => text("testCount", testsPassed, testsTotal)}</Meter.Value>
				</Stack>
				<Meter.Track>
					<Meter.Indicator />
				</Meter.Track>
			</Meter.Root>
			<Chip.Root data-hub-must-fix={mustFixCount} semantic={mustFixCount > 0 ? "warning" : "neutral"} variant="soft">
				<Chip.Label>{text("mustFix", mustFixCount)}</Chip.Label>
			</Chip.Root>
		</Stack>
	);
}

function RunLinks({ run }: { readonly run: DevflowRun }) {
	const text = useTexts();
	const { branch, prUrl, sessionId } = run;
	return (
		<Stack align="center" direction="row" gap="small" wrap="wrap">
			{branch === "" ? null : (
				<>
					<code className={styles.branch}>{branch}</code>
					<CopyButton
						aria-label={text("copyBranch")}
						copiedLabel={text("copied")}
						density="compact"
						errorLabel={text("copyFailed")}
						value={branch}
					/>
				</>
			)}
			{prUrl !== null && isHttpsUrl(prUrl) ? (
				<ButtonLink
					density="compact"
					hierarchy="tertiary"
					href={prUrl}
					iconStart={<OpenInNewIcon />}
					rel="noopener noreferrer"
					target="_blank"
				>
					{text("openPr")}
				</ButtonLink>
			) : null}
			<SessionLink sessionId={sessionId} />
		</Stack>
	);
}

/** What the owner decided at this run's gates, the latest first. */
function Decisions({ run }: { readonly run: DevflowRun }) {
	const text = useTexts();
	const { decisions } = run;
	if (decisions.length === 0) return null;
	return (
		<Disclosure label={text("history", decisions.length)}>
			<ol className={styles.plainList}>
				{decisions.toReversed().map(({ atMs, action, stage, note, overrideMustFix }) => (
					<li key={`${atMs}-${stage}-${action}`}>
						<span>{text("decided", action, stage, overrideMustFix)}</span>{" "}
						<time className={styles.muted} dateTime={new Date(atMs).toISOString()}>
							{text("moment", atMs)}
						</time>
						{note === "" ? null : <p className={styles.written}>{note}</p>}
					</li>
				))}
			</ol>
		</Disclosure>
	);
}

type RunFormProps = { readonly projectId?: ProjectId; readonly onClose: () => void };

function RunForm({ projectId, onClose }: RunFormProps) {
	const text = useTexts();
	const { hub, projects } = useHub();
	const action = useAction();
	const [chosen, setChosen] = useState(projectId ?? projects[0]?.projectId ?? null);
	const [title, setTitle] = useState("");
	const [preset, setPreset] = useState(DEFAULT_PIPELINE_PRESET);
	const [branch, setBranch] = useState("");
	const [sessionId, setSessionId] = useState("");
	const session = sessionId.trim();
	const submit = async () => {
		if (chosen === null) return;
		const draft = { projectId: chosen, title: title.trim(), branch: branch.trim(), preset };
		const made = await action.run((context) =>
			hub.createDevflow({ ...draft, sessionId: session === "" ? null : session }, context),
		);
		if (made.kind === "done") onClose();
	};
	return (
		<Card className={styles.surfaceCard}>
			<Form aria-label={text("newRun")} onFormSubmit={() => void submit()}>
				<Stack align="stretch" gap="medium">
					{projectId === undefined ? <ProjectChoice onPick={setChosen} value={chosen} /> : null}
					<TextField label={text("titleField")} max={LIMITS.title} onChange={setTitle} required value={title} />
					<PresetChoice onPick={setPreset} value={preset} />
					<TextField label={text("branchField")} max={LIMITS.branch} onChange={setBranch} value={branch} />
					<SessionField onChange={setSessionId} value={sessionId} />
					<FormFoot
						act={text("save")}
						action={action}
						disabled={title.trim() === "" || !isSessionText(sessionId)}
						onCancel={onClose}
					/>
				</Stack>
			</Form>
		</Card>
	);
}
