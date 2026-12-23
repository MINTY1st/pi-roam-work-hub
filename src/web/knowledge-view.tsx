// What a project's owner settled: its background, folded away, and its specs.

import { Button, Card, Form, Heading, IconButton, Stack, Text } from "@earendil-works/elanor-react";
import { AddIcon, EditIcon, useAction } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { LIMITS, type Project, type Spec } from "../own.ts";
import { Disclosure, FormFoot, RemoveButton, Section, TextField, useHub, useTexts } from "./hub-kit.tsx";
import styles from "./work-hub.module.css";

export function KnowledgeView({ project }: { readonly project: Project }) {
	const text = useTexts();
	const [editing, setEditing] = useState<string | null>(null);
	const { background, specs } = project;
	const close = () => setEditing(null);
	return (
		<Stack align="stretch" gap="large">
			<Disclosure label={text("background")}>
				<p className={styles.written}>{background === "" ? text("noBackground") : background}</p>
			</Disclosure>
			<Section
				actions={
					<Button
						density="compact"
						hierarchy="secondary"
						iconStart={<AddIcon />}
						onClick={() => setEditing("new")}
					>
						{text("newSpec")}
					</Button>
				}
				title={text("specs")}
			>
				{editing === "new" ? <SpecForm onClose={close} project={project} /> : null}
				{specs.length === 0 && editing === null ? <Text>{text("noSpecs")}</Text> : null}
				<ul className={styles.cards}>
					{specs.map((spec) => (
						<li key={spec.specId}>
							{editing === spec.specId ? (
								<SpecForm onClose={close} project={project} spec={spec} />
							) : (
								<SpecCard onEdit={() => setEditing(spec.specId)} project={project} spec={spec} />
							)}
						</li>
					))}
				</ul>
			</Section>
		</Stack>
	);
}

type SpecCardProps = { readonly project: Project; readonly spec: Spec; readonly onEdit: () => void };

function SpecCard({ project, spec, onEdit }: SpecCardProps) {
	const text = useTexts();
	const { hub } = useHub();
	const { projectId } = project;
	const { specId, title, detail } = spec;
	return (
		<Card>
			<Stack align="start" direction="row" gap="auto">
				<Heading level={3} size={5}>
					{title}
				</Heading>
				<Stack direction="row" gap="xxSmall">
					<IconButton aria-label={text("edit", title)} density="compact" onClick={onEdit}>
						<EditIcon />
					</IconButton>
					<RemoveButton
						name={title}
						onConfirm={async (context) => {
							await hub.removeSpec({ projectId, specId }, context);
						}}
					/>
				</Stack>
			</Stack>
			{detail === "" ? null : <p className={styles.written}>{detail}</p>}
		</Card>
	);
}

type SpecFormProps = { readonly project: Project; readonly spec?: Spec; readonly onClose: () => void };

function SpecForm({ project, spec, onClose }: SpecFormProps) {
	const text = useTexts();
	const { hub } = useHub();
	const action = useAction();
	const [title, setTitle] = useState(spec?.title ?? "");
	const [detail, setDetail] = useState(spec?.detail ?? "");
	const submit = async () => {
		const draft = { specId: spec?.specId, title: title.trim(), detail };
		const put = await action.run((context) => hub.putSpec({ projectId: project.projectId, spec: draft }, context));
		if (put.kind === "done") onClose();
	};
	return (
		<Card>
			<Form
				aria-label={spec === undefined ? text("newSpec") : text("edit", spec.title)}
				onFormSubmit={() => void submit()}
			>
				<Stack align="stretch" gap="medium">
					<TextField label={text("titleField")} max={LIMITS.title} onChange={setTitle} required value={title} />
					<TextField label={text("specDetail")} max={LIMITS.text} onChange={setDetail} rows={4} value={detail} />
					<FormFoot act={text("save")} action={action} disabled={title.trim() === ""} onCancel={onClose} />
				</Stack>
			</Form>
		</Card>
	);
}
