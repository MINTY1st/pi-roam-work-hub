// A run's execution, in its task's drawer and in the approval inbox alike: how a task starts one, its state, its gate and
// Stop, and what `gh` said of its pull request.

import { Button, Chip, Form, Heading, Notice, Stack } from "@earendil-works/elanor-react";
import {
	BoltIcon,
	ConfirmPopover,
	ErrorLine,
	RefreshIcon,
	StopCircleIcon,
	useAction,
	WarningIcon,
} from "@earendil-works/pi-roam/v1/web";
import { useId, useState } from "react";
import type { RepoKey } from "../contract.ts";
import { latestRunForTask } from "../domain/board-logic.ts";
import { isActiveManagedRun } from "../domain/devflow-logic.ts";
import {
	DEFAULT_PIPELINE_PRESET,
	type DevflowRun,
	type GateStatus,
	LIMITS,
	type PrSyncSnapshot,
	type Task,
} from "../own.ts";
import { Gate } from "./gate-form.tsx";
import { FormFoot, HubLink, newOperationId, PresetChoice, TextField, useHub, useTexts } from "./hub-kit.tsx";
import styles from "./work-hub.module.css";

const GATE_TONES = {
	running: "neutral",
	awaiting_approval: "warning",
	approved: "positive",
	changes_requested: "negative",
	completed: "neutral",
} as const;

const EXECUTION_TONES = {
	manual: "neutral",
	queued: "neutral",
	awaiting_provider: "warning",
	dispatching: "neutral",
	running: "neutral",
	awaiting_approval: "warning",
	changes_requested: "negative",
	stopping: "warning",
	stopped: "neutral",
	completed: "positive",
	failed: "negative",
} as const;

const CI_TONES = {
	passing: "positive",
	failing: "negative",
	pending: "warning",
	none: "neutral",
	unknown: "neutral",
} as const;

const REPO_KEY = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/;

/** The colour of a run that needs the owner, or undefined. */
export function urgentTone({ managed, executionState, gateStatus }: DevflowRun) {
	const tone = managed ? EXECUTION_TONES[executionState] : GATE_TONES[gateStatus];
	const isUrgent = ["awaiting_approval", "changes_requested", "failed"].includes(
		managed ? executionState : gateStatus,
	);
	return isUrgent ? tone : undefined;
}

export function GateChip({ status, density }: { readonly status: GateStatus; readonly density?: "compact" }) {
	const text = useTexts();
	return (
		<Chip.Root density={density} semantic={GATE_TONES[status]} variant="soft">
			<Chip.Label>{text("gateStatus", status)}</Chip.Label>
		</Chip.Root>
	);
}

/** How far a run is: what its provider said last, or for a manual one its gate. */
export function RunStateChip({ run, density }: { readonly run: DevflowRun; readonly density?: "compact" }) {
	const text = useTexts();
	const { managed, executionState, gateStatus } = run;
	if (!managed) return <GateChip density={density} status={gateStatus} />;
	return (
		<Chip.Root
			density={density}
			data-hub-execution-state={executionState}
			semantic={EXECUTION_TONES[executionState]}
			variant="soft"
		>
			<Chip.Label>{text("executionState", executionState)}</Chip.Label>
		</Chip.Root>
	);
}

/** On a task's card: its pipeline's state, and its pull request's. */
export function TaskExecution({ task }: { readonly task: Task }) {
	const { devflows } = useHub();
	const run = latestRunForTask(devflows, task.taskId);
	if (run === undefined || (!run.managed && run.prSync === null)) return null;
	return (
		<div className={styles.line}>
			{run.managed ? <RunStateChip run={run} /> : null}
			{run.prSync === null ? null : <PrFacts prSync={run.prSync} />}
		</div>
	);
}

/** In a task's drawer: its latest run with what the owner can do to it, and for a task in the backlog a new one. */
export function ExecutionPanel({ task }: { readonly task: Task }) {
	const text = useTexts();
	const { devflows } = useHub();
	const run = latestRunForTask(devflows, task.taskId);
	const canStart = task.column === "backlog" && (run === undefined || !isActiveManagedRun(run));
	const headingId = useId();
	if (run === undefined && !canStart) return null;
	return (
		<section aria-labelledby={headingId} className={styles.executionPanel} data-hub-execution="">
			<Heading id={headingId} level={3} size={5}>
				{text("executionSection")}
			</Heading>
			{run === undefined ? null : (
				<>
					<div className={styles.line}>
						<RunStateChip run={run} />
						<HubLink route={{ view: "devflow", runId: run.runId }}>{text("openRun")}</HubLink>
					</div>
					<RunControls run={run} />
				</>
			)}
			{canStart ? <StartPipeline task={task} /> : null}
		</section>
	);
}

/** A run's goal, what holds it up, its pull request, its gate and Stop. */
export function RunControls({ run }: { readonly run: DevflowRun }) {
	const text = useTexts();
	const { managed, executionState, gateStatus, currentStage, gateRevision, approvedGoal, lastError } = run;
	const isAtGate = gateStatus === "awaiting_approval" && (!managed || executionState === "awaiting_approval");
	return (
		<>
			{approvedGoal === null ? null : (
				<p className={styles.written}>
					<span className={styles.muted}>{text("goalField")}: </span>
					{approvedGoal}
				</p>
			)}
			{managed ? <ProviderNotice run={run} /> : null}
			{lastError === null ? null : <ErrorLine text={lastError} />}
			<PrSyncRow run={run} />
			{isAtGate ? <Gate key={`${currentStage}-${gateRevision}`} run={run} /> : null}
			{isActiveManagedRun(run) && executionState !== "stopping" ? <StopRun run={run} /> : null}
		</>
	);
}

/** Why a run doesn't go on, where that is for want of one provider. */
function ProviderNotice({ run }: { readonly run: DevflowRun }) {
	const text = useTexts();
	const { providerStatus } = useHub();
	const isWaiting = run.executionState === "awaiting_provider" || run.executionState === "queued";
	if (!isWaiting || providerStatus.state === "connected") return null;
	return (
		<Notice.Root live={false} semantic="information">
			<Notice.Icon />
			<Notice.Title>
				{text(providerStatus.state === "conflict" ? "providerConflict" : "providerUnconfigured")}
			</Notice.Title>
		</Notice.Root>
	);
}

function StopRun({ run: { runId, title } }: { readonly run: DevflowRun }) {
	const text = useTexts();
	const { hub } = useHub();
	const [operationId, setOperationId] = useState(newOperationId);
	return (
		<div>
			<ConfirmPopover
				act={text("stopRun")}
				onConfirm={async (context) => {
					await hub.stopManagedRun({ runId, operationId }, context);
					setOperationId(newOperationId());
				}}
				text={text("stopRunWarning")}
				title={text("stopRunTitle", title)}
				trigger={
					<Button density="compact" hierarchy="secondary" iconStart={<StopCircleIcon />} semantic="negative">
						{text("stopRun")}
					</Button>
				}
			/>
		</div>
	);
}

function StartPipeline({ task }: { readonly task: Task }) {
	const text = useTexts();
	const [isAsking, setIsAsking] = useState(false);
	if (isAsking) return <StartForm onClose={() => setIsAsking(false)} task={task} />;
	return (
		<div>
			<Button density="compact" iconStart={<BoltIcon />} onClick={() => setIsAsking(true)}>
				{text("startPipeline")}
			</Button>
		</div>
	);
}

type StartFormProps = { readonly task: Task; readonly onClose: () => void };

const NOTHING = { goal: "", preset: DEFAULT_PIPELINE_PRESET, repository: "", branch: "" };
type StartFields = typeof NOTHING;

const orNull = (words: string) => (words.trim() === "" ? null : words.trim());
const isRepoKey = (words: string) => words.trim() === "" || REPO_KEY.test(words.trim());

/** Asks what the pipeline is to reach. One operation, however often it has to be sent. */
function StartForm({ task: { taskId }, onClose }: StartFormProps) {
	const text = useTexts();
	const { hub } = useHub();
	const action = useAction();
	const [operationId] = useState(newOperationId);
	const [fields, setFields] = useState(NOTHING);
	const { preset, repository, branch } = fields;
	const goal = fields.goal.trim();
	const submit = async () => {
		const repoKey = orNull(repository) as RepoKey | null;
		const draft = { taskId, goal, preset, repoKey, baseBranch: orNull(branch), operationId };
		const started = await action.run((context) => hub.startManagedRun(draft, context));
		if (started.kind === "done") onClose();
	};
	return (
		<Form aria-label={text("startPipelineTitle")} onFormSubmit={() => void submit()}>
			<Stack align="stretch" gap="medium">
				<Heading level={4} size={6}>
					{text("startPipelineTitle")}
				</Heading>
				<p className={styles.muted}>{text("startPipelineHint")}</p>
				<StartFieldList fields={fields} onChange={(changed) => setFields({ ...fields, ...changed })} />
				<FormFoot
					act={text("confirmReady")}
					action={action}
					disabled={goal === "" || !isRepoKey(repository)}
					onCancel={onClose}
				/>
			</Stack>
		</Form>
	);
}

type StartFieldListProps = {
	readonly fields: StartFields;
	readonly onChange: (changed: Partial<StartFields>) => void;
};

function StartFieldList({ fields: { goal, preset, repository, branch }, onChange }: StartFieldListProps) {
	const text = useTexts();
	return (
		<>
			<TextField
				label={text("goalField")}
				max={LIMITS.summary}
				onChange={(next) => onChange({ goal: next })}
				required
				rows={3}
				value={goal}
			/>
			<PresetChoice onPick={(next) => onChange({ preset: next })} value={preset} />
			<TextField
				label={text("repoKeyField")}
				max={64}
				onChange={(next) => onChange({ repository: next })}
				problem={isRepoKey(repository) ? undefined : text("repoKeyProblem")}
				value={repository}
			/>
			<TextField
				label={text("baseBranchField")}
				max={LIMITS.branch}
				onChange={(next) => onChange({ branch: next })}
				value={branch}
			/>
		</>
	);
}

/** What `gh` said of the run's pull request, and the button that asks it again. */
function PrSyncRow({ run: { runId, prUrl, prSync } }: { readonly run: DevflowRun }) {
	const text = useTexts();
	const { hub } = useHub();
	const action = useAction();
	if (prUrl === null) return null;
	return (
		<Stack align="stretch" gap="xSmall">
			<div className={styles.prSyncRow}>
				{prSync === null ? null : (
					<>
						<PrFacts prSync={prSync} />
						<span className={styles.muted}>{text("checkedAt", prSync.checkedAtMs)}</span>
					</>
				)}
				<Button
					density="compact"
					hierarchy="tertiary"
					iconStart={<RefreshIcon />}
					onClick={() => void action.run((context) => hub.syncPrStatus({ runId }, context))}
					pending={action.pending}
				>
					{text("syncPr")}
				</Button>
			</div>
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</Stack>
	);
}

type Fact = { readonly label: string; readonly tone: "neutral" | "positive" | "warning" | "negative" };

function PrFacts({ prSync }: { readonly prSync: PrSyncSnapshot }) {
	const text = useTexts();
	const { status, prState, isDraft, ciStatus, mergeConflict } = prSync;
	const facts: Fact[] = [];
	if (status === "synced") {
		const state = prState === "open" && isDraft ? "draft" : prState;
		if (state !== undefined)
			facts.push({ label: text("prStateLabel", state), tone: state === "merged" ? "positive" : "neutral" });
		facts.push({ label: text("ciStatusLabel", ciStatus), tone: CI_TONES[ciStatus] });
	} else facts.push({ label: text("prSyncFallback", status), tone: "warning" });
	const hasConflict = status === "synced" && mergeConflict === "conflicting";
	return (
		<span className={styles.prSyncRow} data-hub-pr={status}>
			{facts.map(({ label, tone }) => (
				<Chip.Root data-hub-pr-fact="" density="compact" key={label} semantic={tone} variant="soft">
					<Chip.Label>{label}</Chip.Label>
				</Chip.Root>
			))}
			{hasConflict ? (
				<Chip.Root data-hub-pr-fact="" density="compact" semantic="negative" variant="soft">
					<WarningIcon />
					<Chip.Label>{text("mergeConflictLabel")}</Chip.Label>
				</Chip.Root>
			) : null}
		</span>
	);
}
