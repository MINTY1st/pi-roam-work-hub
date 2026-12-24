// A project's decision log: the decisions in force first, the older ones subdued and folded away.

import {
	Button,
	Card,
	Chip,
	Form,
	Heading,
	IconButton,
	SegmentedControl,
	Stack,
	Text,
} from "@earendil-works/elanor-react";
import { AddIcon, EditIcon, useAction } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { ADR_STATUSES, type Adr, type AdrStatus, LIMITS, type Project } from "../own.ts";
import {
	Choice,
	Disclosure,
	FormFoot,
	optionsOf,
	RemoveButton,
	Section,
	TextField,
	useHub,
	useTexts,
} from "./hub-kit.tsx";
import styles from "./work-hub.module.css";

const ADR_TONES = { proposed: "warning", accepted: "positive", superseded: "neutral", deprecated: "neutral" } as const;
const PARTS = ["context", "decision", "rationale", "alternatives"] as const;
const FILTERS = ["all", ...ADR_STATUSES] as const;
type Filter = (typeof FILTERS)[number];

const isOlder = ({ status }: Adr) => status === "superseded" || status === "deprecated";

export function AdrView({ project }: { readonly project: Project }) {
	const text = useTexts();
	const [filter, setFilter] = useState<Filter>("all");
	const [adding, setAdding] = useState(false);
	const shown = project.adrs
		.filter(({ status }) => filter === "all" || status === filter)
		.toSorted((left, right) => right.updatedAtMs - left.updatedAtMs);
	const older = shown.filter(isOlder);
	return (
		<Section
			actions={
				<Button density="compact" hierarchy="secondary" iconStart={<AddIcon />} onClick={() => setAdding(true)}>
					{text("newAdr")}
				</Button>
			}
			title={text("adrs")}
		>
			<div className={styles.scrollRow}>
				<SegmentedControl.Root<Filter>
					aria-label={text("adrFilter")}
					onValueChange={([next]) => {
						if (next !== undefined) setFilter(next);
					}}
					value={[filter]}
				>
					{FILTERS.map((name) => (
						<SegmentedControl.Item key={name} value={name}>
							{name === "all" ? text("all") : text("adrStatus", name)}
						</SegmentedControl.Item>
					))}
				</SegmentedControl.Root>
			</div>
			{adding ? <AdrForm onClose={() => setAdding(false)} project={project} /> : null}
			{shown.length === 0 ? <Text>{text("noAdrs")}</Text> : null}
			<AdrList adrs={shown.filter((adr) => !isOlder(adr))} project={project} />
			{older.length === 0 ? null : (
				<Disclosure key={filter} label={text("olderAdrs", older.length)} open={filter !== "all"}>
					<AdrList adrs={older} project={project} />
				</Disclosure>
			)}
		</Section>
	);
}

function AdrList({ adrs, project }: { readonly adrs: readonly Adr[]; readonly project: Project }) {
	return (
		<ul className={styles.plainList}>
			{adrs.map((adr) => (
				<AdrCard adr={adr} key={adr.adrId} project={project} />
			))}
		</ul>
	);
}

function AdrCard({ adr, project }: { readonly adr: Adr; readonly project: Project }) {
	const text = useTexts();
	const { hub } = useHub();
	const [editing, setEditing] = useState(false);
	const { adrId, title, status } = adr;
	if (editing)
		return (
			<li>
				<AdrForm adr={adr} onClose={() => setEditing(false)} project={project} />
			</li>
		);
	return (
		<Card
			className={`${styles.surfaceCard} ${styles.accentCard} ${isOlder(adr) ? styles.subdued : ""}`}
			data-adr-status={status}
			data-tone={ADR_TONES[status]}
			render={<li />}
		>
			<Stack align="start" direction="row" gap="auto">
				<Stack align="center" direction="row" gap="small" wrap="wrap">
					<Heading level={3} size={5}>
						{title}
					</Heading>
					<Chip.Root semantic={ADR_TONES[status]} variant="soft">
						<Chip.Label>{text("adrStatus", status)}</Chip.Label>
					</Chip.Root>
				</Stack>
				<Stack direction="row" gap="xxSmall">
					<IconButton aria-label={text("edit", title)} density="compact" onClick={() => setEditing(true)}>
						<EditIcon />
					</IconButton>
					<RemoveButton
						name={title}
						onConfirm={async (context) => {
							await hub.removeAdr({ projectId: project.projectId, adrId }, context);
						}}
					/>
				</Stack>
			</Stack>
			<dl className={styles.facts}>
				{PARTS.filter((part) => adr[part] !== "").map((part) => (
					<div key={part}>
						<dt>{text(part)}</dt>
						<dd className={styles.written}>{adr[part]}</dd>
					</div>
				))}
			</dl>
		</Card>
	);
}

type AdrFormProps = { readonly project: Project; readonly adr?: Adr; readonly onClose: () => void };
type AdrDraftFields = Pick<Adr, "title" | "status" | (typeof PARTS)[number]>;

const NEW_ADR: AdrDraftFields = {
	title: "",
	status: "proposed",
	context: "",
	decision: "",
	rationale: "",
	alternatives: "",
};

function AdrForm({ project, adr, onClose }: AdrFormProps) {
	const text = useTexts();
	const { hub } = useHub();
	const action = useAction();
	const [draft, setDraft] = useState<AdrDraftFields>(adr ?? NEW_ADR);
	const submit = async () => {
		const { title, status, context: background, decision, rationale, alternatives } = draft;
		const record = { title: title.trim(), status, context: background, decision, rationale, alternatives };
		const put = await action.run((context) =>
			hub.putAdr({ projectId: project.projectId, adr: { adrId: adr?.adrId, ...record } }, context),
		);
		if (put.kind === "done") onClose();
	};
	return (
		<Card className={styles.surfaceCard}>
			<Form
				aria-label={adr === undefined ? text("newAdr") : text("edit", adr.title)}
				onFormSubmit={() => void submit()}
			>
				<Stack align="stretch" gap="medium">
					<TextField
						label={text("titleField")}
						max={LIMITS.title}
						onChange={(title) => setDraft({ ...draft, title })}
						required
						value={draft.title}
					/>
					<Choice<AdrStatus>
						label={text("adrStatusField")}
						onPick={(status) => setDraft({ ...draft, status })}
						options={optionsOf(ADR_STATUSES, (value) => text("adrStatus", value))}
						value={draft.status}
					/>
					{PARTS.map((part) => (
						<TextField
							key={part}
							label={text(part)}
							max={LIMITS.text}
							onChange={(value) => setDraft({ ...draft, [part]: value })}
							rows={2}
							value={draft[part]}
						/>
					))}
					<FormFoot act={text("save")} action={action} disabled={draft.title.trim() === ""} onCancel={onClose} />
				</Stack>
			</Form>
		</Card>
	);
}
