// The brief intake's form: notes in, a project with its specs, decisions and tasks out. The preview follows the notes as
// they are typed, until the owner edits it.

import {
	Button,
	Card,
	Form,
	Heading,
	IconButton,
	Notice,
	SelectionControlAndLabel,
	Stack,
	Switch,
	Text,
} from "@earendil-works/elanor-react";
import { AddIcon, DeleteIcon, navigate, useAction } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { type ParsedHandoff, parseHandoff } from "../domain/handoff-parser.ts";
import {
	DEFAULT_PIPELINE_PRESET,
	type HandoffDraft,
	LIMITS,
	type PipelinePreset,
	TASK_PRIORITIES,
	type TaskPriority,
} from "../own.ts";
import {
	Choice,
	DayField,
	FormFoot,
	hubPath,
	isSessionText,
	optionsOf,
	PresetChoice,
	Section,
	SessionField,
	TextField,
	useHub,
	useTexts,
} from "./hub-kit.tsx";
import styles from "./work-hub.module.css";

type HandoffFields = {
	readonly title: string;
	readonly summary: string;
	readonly notes: string;
	readonly priority: TaskPriority;
	readonly dueDate: string;
	readonly sessionId: string;
	readonly branch: string;
	readonly makesRun: boolean;
	readonly preset: PipelinePreset;
};

const EMPTY: HandoffFields = {
	title: "",
	summary: "",
	notes: "",
	priority: "medium",
	dueDate: "",
	sessionId: "",
	branch: "",
	makesRun: false,
	preset: DEFAULT_PIPELINE_PRESET,
};

function draftOf(fields: HandoffFields, preview: ParsedHandoff): HandoffDraft {
	const { title, summary, priority, dueDate, sessionId, branch, makesRun, preset } = fields;
	const draft: HandoffDraft = {
		title: title.trim(),
		summary,
		background: preview.background,
		specs: [...preview.specs],
		adrs: [...preview.adrs],
		tasks: [...preview.tasks],
		priority,
		dueDate: dueDate === "" ? null : dueDate,
		sessionId: sessionId.trim() === "" ? null : sessionId.trim(),
	};
	return makesRun ? { ...draft, devflow: { branch: branch.trim(), preset } } : draft;
}

/** What keeps the handoff from being sent, in the reader's words. */
function useProblem(draft: HandoffDraft): string | undefined {
	const text = useTexts();
	if (draft.title === "") return text("titleMissing");
	if (draft.tasks.length === 0) return text("needsTask");
	const items = [...draft.specs, ...draft.adrs, ...draft.tasks];
	return items.some(({ title }) => title.trim() === "") ? text("emptyItem") : undefined;
}

type HandoffFormProps = {
	/** Called once the project is made, before the page goes to it. */
	readonly onMade: () => void;
};

export function HandoffForm({ onMade }: HandoffFormProps) {
	const text = useTexts();
	const { hub } = useHub();
	const action = useAction();
	const [fields, setFields] = useState(EMPTY);
	const [edited, setEdited] = useState<ParsedHandoff | null>(null);
	const preview = edited ?? parseHandoff(fields.notes);
	const draft = draftOf(fields, preview);
	const problem = useProblem(draft);
	const submit = async () => {
		const made = await action.run((context) => hub.intakeHandoff(draft, context));
		if (made.kind !== "done") return;
		onMade();
		navigate(hubPath({ view: "project", projectId: made.value.projectId, tab: "knowledge" }));
	};
	return (
		<Form aria-label={text("handoff")} onFormSubmit={() => void submit()}>
			<Stack align="stretch" gap="large">
				<Text>{text("handoffIntro")}</Text>
				<div className={styles.handoff}>
					<HandoffFieldList fields={fields} onChange={(changed) => setFields({ ...fields, ...changed })} />
					<Preview isEdited={edited !== null} onEdit={setEdited} preview={preview} />
				</div>
				{problem === undefined ? null : <Text className={styles.muted}>{problem}</Text>}
				<FormFoot
					act={text("createProject")}
					action={action}
					disabled={problem !== undefined || !isSessionText(fields.sessionId)}
				/>
			</Stack>
		</Form>
	);
}

type HandoffFieldListProps = {
	readonly fields: HandoffFields;
	readonly onChange: (changed: Partial<HandoffFields>) => void;
};

function HandoffFieldList({ fields, onChange }: HandoffFieldListProps) {
	const text = useTexts();
	return (
		<Stack align="stretch" gap="medium">
			<TextField
				label={text("titleField")}
				max={LIMITS.title}
				onChange={(title) => onChange({ title })}
				required
				value={fields.title}
			/>
			<TextField
				label={text("summaryField")}
				max={LIMITS.summary}
				onChange={(summary) => onChange({ summary })}
				value={fields.summary}
			/>
			<TextField
				hint={text("notesHint")}
				label={text("notes")}
				max={LIMITS.background}
				onChange={(notes) => onChange({ notes })}
				rows={12}
				value={fields.notes}
			/>
			<PlanFields fields={fields} onChange={onChange} />
		</Stack>
	);
}

/** What the new tasks and the run start with. */
function PlanFields({ fields, onChange }: HandoffFieldListProps) {
	const text = useTexts();
	return (
		<>
			<Choice<TaskPriority>
				label={text("priorityField")}
				onPick={(priority) => onChange({ priority })}
				options={optionsOf(TASK_PRIORITIES, (value) => text("priority", value))}
				value={fields.priority}
			/>
			<DayField label={text("dueDate")} onChange={(dueDate) => onChange({ dueDate })} value={fields.dueDate} />
			<SessionField onChange={(sessionId) => onChange({ sessionId })} value={fields.sessionId} />
			<SelectionControlAndLabel
				control={
					<Switch.Root checked={fields.makesRun} onCheckedChange={(makesRun) => onChange({ makesRun })}>
						<Switch.Thumb />
					</Switch.Root>
				}
			>
				{text("makeRun")}
			</SelectionControlAndLabel>
			{fields.makesRun ? (
				<>
					<PresetChoice onPick={(preset) => onChange({ preset })} value={fields.preset} />
					<TextField
						label={text("branchField")}
						max={LIMITS.branch}
						onChange={(branch) => onChange({ branch })}
						value={fields.branch}
					/>
				</>
			) : null}
		</>
	);
}

type PreviewProps = {
	readonly preview: ParsedHandoff;
	readonly isEdited: boolean;
	/** Takes the owner's preview, or with null follows the notes again. */
	readonly onEdit: (preview: ParsedHandoff | null) => void;
};

function Preview({ preview, isEdited, onEdit }: PreviewProps) {
	const text = useTexts();
	const { specs, adrs, tasks } = preview;
	return (
		<Card className={styles.surfaceCard}>
			<Section title={text("preview")}>
				{isEdited ? (
					<Notice.Root semantic="information">
						<Notice.Icon />
						<Notice.Title>{text("previewEdited")}</Notice.Title>
						<Notice.Actions>
							<Notice.Action onClick={() => onEdit(null)}>{text("readAgain")}</Notice.Action>
						</Notice.Actions>
					</Notice.Root>
				) : null}
				<PreviewItems
					add={text("addSpec")}
					items={specs}
					labelOf={(index) => text("previewSpec", index)}
					make={() => ({ title: "", detail: "" })}
					onChange={(next) => onEdit({ ...preview, specs: next })}
					title={text("specs")}
				/>
				<PreviewItems
					add={text("addAdr")}
					items={adrs}
					labelOf={(index) => text("previewAdr", index)}
					make={() => ({ title: "", decision: "" })}
					onChange={(next) => onEdit({ ...preview, adrs: next })}
					title={text("adrs")}
				/>
				<PreviewItems
					add={text("addTask")}
					items={tasks}
					labelOf={(index) => text("previewTask", index)}
					make={() => ({ title: "", done: false })}
					onChange={(next) => onEdit({ ...preview, tasks: next })}
					title={text("tab", "tasks")}
				/>
			</Section>
		</Card>
	);
}

type PreviewItemsProps<Item extends { readonly title: string }> = {
	readonly title: string;
	readonly add: string;
	readonly items: readonly Item[];
	readonly labelOf: (index: number) => string;
	readonly make: () => Item;
	readonly onChange: (items: readonly Item[]) => void;
};

function PreviewItems<Item extends { readonly title: string }>(list: PreviewItemsProps<Item>) {
	const { title, add, items, labelOf, make, onChange } = list;
	const text = useTexts();
	return (
		<Stack align="stretch" gap="small">
			<Heading level={3} size={5}>
				{title} ({text("count", items.length)})
			</Heading>
			<ol className={styles.plainList}>
				{items.map((item, index) => {
					const label = labelOf(index + 1);
					return (
						// biome-ignore lint/suspicious/noArrayIndexKey: a parsed line has no name of its own but its place
						<li className={styles.previewItem} key={index}>
							<TextField
								label={label}
								max={LIMITS.title}
								onChange={(next) => onChange(items.with(index, { ...item, title: next }))}
								quiet
								value={item.title}
							/>
							<IconButton
								aria-label={text("remove", label)}
								density="compact"
								onClick={() => onChange(items.toSpliced(index, 1))}
							>
								<DeleteIcon />
							</IconButton>
						</li>
					);
				})}
			</ol>
			<div>
				<Button
					density="compact"
					hierarchy="tertiary"
					iconStart={<AddIcon />}
					onClick={() => onChange([...items, make()])}
				>
					{add}
				</Button>
			</div>
		</Stack>
	);
}
