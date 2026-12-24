// What the hub's views share: the hub as its owner holds it, its links, and its form parts.

import {
	Button,
	ButtonLink,
	Chip,
	Collapsible,
	Dropdown,
	EmptyState,
	Field,
	Heading,
	IconButton,
	Input,
	Stack,
	TextArea,
} from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { uuidv7 } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
	type Action,
	ArrowBackIcon,
	CodeIcon,
	ConfirmPopover,
	DeleteIcon,
	DescriptionIcon,
	ErrorLine,
	type Held,
	homePath,
	useAction,
	useHeld,
	useLinkHref,
	useLinks,
	useMe,
	useMessages,
	usePopup,
} from "@earendil-works/pi-roam/v1/web";
import { createContext, type ReactNode, use, useId } from "react";
import { type OperationId, type ProjectId, WorkHubApp } from "../contract.ts";
import { projectTone } from "../domain/board-logic.ts";
import { isSessionId } from "../domain/domain.ts";
import { messages } from "../i18n/messages.ts";
import { LIMITS, PIPELINE_PRESETS, type PipelinePreset, type Project, WorkHubRemote } from "../own.ts";
import styles from "./work-hub.module.css";
import { type WorkHubRoute, workHubRoute } from "./work-hub-route.ts";

/** The catalog's texts in the reader's language. */
export function useTexts() {
	return useMessages(messages).t;
}

const READ_HUB = ["snapshot"] as const;
export type HeldHub = Held<typeof WorkHubRemote, typeof READ_HUB>;

/** The hub as an owner's page holds it; anyone else holds nothing. */
export function useOwnedHub() {
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	const hold = useHeld(WorkHubRemote, owner ? {} : undefined, READ_HUB);
	return { me, owner, hold };
}

export const HubContext = createContext<HeldHub | null>(null);

/** The hub the app holds: its data and its methods. Only the app's own views read it, under its provider. */
export function useHub() {
	const held = use(HubContext);
	if (held === null) throw new Error("a work hub view is outside the app");
	return { ...held.data.snapshot, hub: held.plain };
}

/** Names one thing the owner asked for, so that the server does it once however often it is sent. */
export const newOperationId = () => uuidv7() as OperationId;

/** Opens the brief intake over the view shown. The app's shell, which holds the drawer, provides it. */
export const HandoffContext = createContext<() => void>(() => undefined);

/** The way out for work that has no brief in the hub yet. */
export function HandoffButton() {
	const text = useTexts();
	const openHandoff = use(HandoffContext);
	return (
		<Button density="compact" hierarchy="secondary" iconStart={<DescriptionIcon />} onClick={openHandoff}>
			{text("handoff")}
		</Button>
	);
}

/** The page's path of one of the hub's views. */
export function hubPath(route: WorkHubRoute): string {
	return homePath(workHubRoute.format(route), WorkHubApp);
}

type HubLinkProps = {
	readonly route: WorkHubRoute;
	readonly current?: boolean;
	readonly children: ReactNode;
};

/** A link to one of the hub's views, marked where it is the one shown. */
export function HubLink({ route, current = false, children }: HubLinkProps) {
	const linkHref = useLinkHref();
	return (
		<ButtonLink
			aria-current={current ? "page" : undefined}
			className={styles.hubLink}
			hierarchy={current ? "secondary" : "tertiary"}
			href={linkHref(hubPath(route))}
		>
			{children}
		</ButtonLink>
	);
}

/** Leaves the hub for the chat: the coding app at its start, as the page remembers no conversation left behind. */
export function BackToChat() {
	const text = useTexts();
	const linkHref = useLinkHref();
	return (
		<ButtonLink
			className={styles.backToChat}
			hierarchy="tertiary"
			href={linkHref(homePath([], CodingApp))}
			iconStart={<ArrowBackIcon />}
		>
			{text("backToChat")}
		</ButtonLink>
	);
}

/** Opens the session something is worked on in, in the coding app. */
export function SessionLink({ sessionId }: { readonly sessionId: string | null }) {
	const text = useTexts();
	const links = useLinks();
	if (sessionId === null || !isSessionId(sessionId)) return null;
	// A session is a workspace of the same id; whether this one exists, the coding app says.
	const workspace = sessionId as WorkspaceId;
	return (
		<ButtonLink
			density="compact"
			hierarchy="tertiary"
			href={links.href({ kind: "workspace", workspace }, { kind: "app", app: CodingApp })}
			iconStart={<CodeIcon />}
		>
			{text("openSession")}
		</ButtonLink>
	);
}

/** A project's name beside the dot of its colour. */
export function ProjectBadge({ project }: { readonly project: Pick<Project, "projectId" | "title"> }) {
	return (
		<span className={styles.projectBadge} data-project-tone={projectTone(project.projectId)}>
			<span className={styles.projectName}>{project.title}</span>
		</span>
	);
}

/** The ID of the brief a project came from; nothing for a project without one. */
export function BriefIdChip({ briefId }: Pick<Project, "briefId">) {
	const text = useTexts();
	if (briefId === null) return null;
	return (
		<Chip.Root data-hub-brief-id={briefId} variant="soft">
			<Chip.Label>{text("briefIdLabel", briefId)}</Chip.Label>
		</Chip.Root>
	);
}

type SectionProps = {
	readonly title: string;
	readonly actions?: ReactNode;
	readonly children: ReactNode;
};

export function Section({ title, actions, children }: SectionProps) {
	const titleId = useId();
	return (
		<section aria-labelledby={titleId} className={styles.section}>
			<Stack align="center" direction="row" gap="auto" wrap="wrap">
				<Heading id={titleId} level={2} size={4}>
					{title}
				</Heading>
				{actions}
			</Stack>
			{children}
		</section>
	);
}

/** What an empty hub offers: the sample project at one click, or a brief of the owner's own. */
export function EmptyHub() {
	const text = useTexts();
	const { hub } = useHub();
	const action = useAction();
	return (
		<EmptyState.Root>
			<EmptyState.Title level={2}>{text("welcomeTitle")}</EmptyState.Title>
			<EmptyState.Description>{text("welcomeBody")}</EmptyState.Description>
			<EmptyState.Actions>
				<Button
					onClick={() => void action.run((context) => hub.loadSampleProject({}, context))}
					pending={action.pending}
				>
					{text("loadSample")}
				</Button>
				<HandoffButton />
			</EmptyState.Actions>
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</EmptyState.Root>
	);
}

type DisclosureProps = { readonly label: string; readonly open?: boolean; readonly children: ReactNode };

/** A part folded away until it is asked for. */
export function Disclosure({ label, open = false, children }: DisclosureProps) {
	return (
		<Collapsible.Root defaultOpen={open}>
			<Collapsible.Trigger render={<Button density="compact" hierarchy="secondary" />}>{label}</Collapsible.Trigger>
			<Collapsible.Panel>
				<div className={styles.disclosed}>{children}</div>
			</Collapsible.Panel>
		</Collapsible.Root>
	);
}

type TextFieldProps = {
	readonly label: string;
	readonly value: string;
	readonly onChange: (value: string) => void;
	readonly max: number;
	/** Shown under the field: what it is for. */
	readonly hint?: string;
	/** What is wrong with the value, which the field then says. */
	readonly problem?: string;
	readonly required?: boolean;
	/** A field of several lines. */
	readonly rows?: number;
	/** Leaves the label to screen readers, where the place says it already. */
	readonly quiet?: boolean;
};

export function TextField({ label, value, onChange, max, hint, problem, rows, quiet, required }: TextFieldProps) {
	const wrong = problem !== undefined;
	return (
		<Field.Root className={styles.field} invalid={wrong}>
			<Field.Label className={quiet ? styles.quiet : undefined}>{label}</Field.Label>
			{rows === undefined ? (
				<Input maxLength={max} onValueChange={onChange} required={required} value={value} />
			) : (
				<TextArea maxLength={max} onValueChange={onChange} required={required} rows={rows} value={value} />
			)}
			{hint === undefined ? null : <Field.Description>{hint}</Field.Description>}
			{wrong ? <Field.Error match>{problem}</Field.Error> : null}
		</Field.Root>
	);
}

type DayFieldProps = Pick<TextFieldProps, "label" | "value" | "onChange" | "problem">;

/** A day, in the browser's own picker; empty is none. */
export function DayField({ label, value, onChange, problem }: DayFieldProps) {
	const wrong = problem !== undefined;
	return (
		<Field.Root className={styles.field} invalid={wrong}>
			<Field.Label>{label}</Field.Label>
			<Field.Control className={styles.day} onValueChange={onChange} type="date" value={value} />
			{wrong ? <Field.Error match>{problem}</Field.Error> : null}
		</Field.Root>
	);
}

export type Option<Value extends string> = { readonly value: Value; readonly label: string };

type ChoiceProps<Value extends string> = {
	readonly label: string;
	readonly value: Value | null;
	/** Shown while there is no value. */
	readonly placeholder?: string;
	readonly options: readonly Option<Value>[];
	readonly onPick: (value: Value) => void;
	readonly disabled?: boolean;
	/** Leaves the label to screen readers. */
	readonly quiet?: boolean;
};

/** One of a few values, in a dropdown with its label. */
export function Choice<Value extends string>(choice: ChoiceProps<Value>) {
	const { label, value, placeholder, options, onPick, disabled, quiet = false } = choice;
	const popup = usePopup();
	return (
		<div className={styles.field}>
			{quiet ? null : (
				<span aria-hidden="true" className={styles.choiceLabel}>
					{label}
				</span>
			)}
			<Dropdown.Root<Value>
				disabled={disabled}
				items={options}
				onOpenChange={popup.onOpenChange}
				onValueChange={(next) => {
					if (next !== null && next !== value) onPick(next);
				}}
				open={popup.open}
				value={value}
			>
				<Dropdown.Trigger aria-label={label}>
					<Dropdown.Value placeholder={placeholder} />
					<Dropdown.Icon />
				</Dropdown.Trigger>
				<ChoiceList options={options} />
			</Dropdown.Root>
		</div>
	);
}

type PresetChoiceProps = { readonly value: PipelinePreset; readonly onPick: (preset: PipelinePreset) => void };

/** The stages a new run goes through. */
export function PresetChoice({ value, onPick }: PresetChoiceProps) {
	const text = useTexts();
	const options = optionsOf(PIPELINE_PRESETS, (preset) => text("preset", preset));
	return <Choice<PipelinePreset> label={text("presetField")} onPick={onPick} options={options} value={value} />;
}

function ChoiceList({ options }: { readonly options: readonly Option<string>[] }) {
	return (
		<Dropdown.Portal>
			<Dropdown.Positioner>
				<Dropdown.Popup>
					<Dropdown.List>
						{options.map((option) => (
							<Dropdown.Item key={option.value} value={option.value}>
								<Dropdown.ItemText>{option.label}</Dropdown.ItemText>
								<Dropdown.ItemIndicator />
							</Dropdown.Item>
						))}
					</Dropdown.List>
				</Dropdown.Popup>
			</Dropdown.Positioner>
		</Dropdown.Portal>
	);
}

/** The values of an enum as a dropdown's options, each named by `nameOf`. */
export function optionsOf<Value extends string>(
	values: readonly Value[],
	nameOf: (value: Value) => string,
): Option<Value>[] {
	return values.map((value) => ({ value, label: nameOf(value) }));
}

export type RemoveButtonProps = {
	readonly name: string;
	readonly warning?: string;
	readonly onConfirm: Parameters<typeof ConfirmPopover>[0]["onConfirm"];
};

/** Deletes something once the owner confirmed it. */
export function RemoveButton({ name, warning, onConfirm }: RemoveButtonProps) {
	const text = useTexts();
	return (
		<ConfirmPopover
			act={text("removeAct")}
			onConfirm={onConfirm}
			text={warning ?? text("removeWarning", name)}
			title={text("remove", name)}
			trigger={
				<IconButton aria-label={text("remove", name)} density="compact" semantic="negative">
					<DeleteIcon />
				</IconButton>
			}
		/>
	);
}

type FormFootProps = {
	readonly action: Action;
	readonly act: string;
	readonly disabled?: boolean;
	readonly onCancel?: () => void;
};

/** A form's end: what the server refused, Cancel, and the form's act. */
export function FormFoot({ action, act, disabled = false, onCancel }: FormFootProps) {
	const text = useTexts();
	return (
		<Stack gap="small">
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
			<Stack direction="row" gap="small">
				<Button density="compact" disabled={disabled} pending={action.pending} type="submit">
					{act}
				</Button>
				{onCancel === undefined ? null : (
					<Button density="compact" hierarchy="secondary" onClick={onCancel}>
						{text("cancel")}
					</Button>
				)}
			</Stack>
		</Stack>
	);
}

type ProjectChoiceProps = { readonly value: ProjectId | null; readonly onPick: (projectId: ProjectId) => void };

/** The project something new goes into. */
export function ProjectChoice({ value, onPick }: ProjectChoiceProps) {
	const text = useTexts();
	const { projects } = useHub();
	const options = projects.map(({ projectId, title }) => ({ value: projectId, label: title }));
	return <Choice<ProjectId> label={text("projectField")} onPick={onPick} options={options} value={value} />;
}

type SessionFieldProps = { readonly value: string; readonly onChange: (sessionId: string) => void };

/** Whether a session field's text can be sent: empty, or a session's ID. */
export const isSessionText = (value: string) => value.trim() === "" || isSessionId(value.trim());

export function SessionField({ value, onChange }: SessionFieldProps) {
	const text = useTexts();
	return (
		<TextField
			hint={text("noSession")}
			label={text("sessionField")}
			max={LIMITS.id}
			onChange={onChange}
			problem={isSessionText(value) ? undefined : text("sessionProblem")}
			value={value}
		/>
	);
}
