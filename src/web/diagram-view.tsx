// A project's diagram: the drawing, the same as a list, and the forms that add to it.

import { Button, Card, Form, IconButton, SegmentedControl, Stack, Text } from "@earendil-works/elanor-react";
import { type Action, AddIcon, DeleteIcon, ErrorLine, useAction } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { type Diagram, type DiagramDirection, LIMITS, NODE_KINDS, type NodeKind, type Project } from "../own.ts";
import { DiagramSvg } from "./diagram-svg.tsx";
import { Choice, Disclosure, optionsOf, Section, TextField, useHub, useTexts } from "./hub-kit.tsx";
import styles from "./work-hub.module.css";

const DIRECTIONS = ["lr", "tb"] as const;

/** `prefix` with the first number no part of the diagram has yet. */
function freeId(prefix: string, taken: readonly { readonly id: string }[]): string {
	const ids = new Set(taken.map(({ id }) => id));
	let number = 1;
	while (ids.has(`${prefix}${number}`)) number += 1;
	return `${prefix}${number}`;
}

type PartProps = {
	readonly diagram: Diagram;
	readonly action: Action;
	/** Stores the changed diagram; answers whether the server took it. */
	readonly change: (diagram: Diagram) => Promise<boolean>;
};

export function DiagramView({ project }: { readonly project: Project }) {
	const text = useTexts();
	const { hub } = useHub();
	const action = useAction();
	const { projectId, title, diagram } = project;
	const change = async (next: Diagram) => {
		const set = await action.run((context) => hub.setDiagram({ projectId, diagram: next }, context));
		return set.kind === "done";
	};
	const name = diagram.title === "" ? text("diagramName", title) : diagram.title;
	const parts = { diagram, action, change };
	return (
		<Section actions={<Direction {...parts} />} title={name}>
			{diagram.nodes.length === 0 ? <Text>{text("noDiagram")}</Text> : <DiagramSvg diagram={diagram} name={name} />}
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
			{diagram.nodes.length === 0 ? null : (
				<Disclosure label={text("nodeList")}>
					<PartList {...parts} />
				</Disclosure>
			)}
			<div className={styles.cards}>
				<NodeForm {...parts} />
				{diagram.nodes.length === 0 ? null : <EdgeForm {...parts} />}
			</div>
		</Section>
	);
}

function Direction({ diagram, action, change }: PartProps) {
	const text = useTexts();
	return (
		<SegmentedControl.Root<DiagramDirection>
			aria-label={text("direction")}
			disabled={action.pending}
			onValueChange={([direction]) => {
				if (direction !== undefined) void change({ ...diagram, direction });
			}}
			value={[diagram.direction]}
		>
			{DIRECTIONS.map((direction) => (
				<SegmentedControl.Item key={direction} value={direction}>
					{text("directionName", direction)}
				</SegmentedControl.Item>
			))}
		</SegmentedControl.Root>
	);
}

/** The diagram without its drawing; a node goes with its connections. */
function PartList({ diagram, action, change }: PartProps) {
	const text = useTexts();
	const { nodes, edges } = diagram;
	const labelOf = (id: string) => nodes.find((node) => node.id === id)?.label ?? id;
	const removal = (name: string, next: Diagram) => (
		<IconButton
			aria-label={text("remove", name)}
			density="compact"
			disabled={action.pending}
			onClick={() => void change(next)}
			semantic="negative"
		>
			<DeleteIcon />
		</IconButton>
	);
	return (
		<ul className={styles.plainList}>
			{nodes.map((node) => (
				<li className={styles.line} key={node.id}>
					<span className={styles.muted}>{text("nodeKind", node.kind)}</span>
					<span>{node.label}</span>
					<span className={styles.muted}>{node.subtitle}</span>
					{removal(node.label, {
						...diagram,
						nodes: nodes.filter(({ id }) => id !== node.id),
						edges: edges.filter(({ from, to }) => from !== node.id && to !== node.id),
					})}
				</li>
			))}
			{edges.map((edge) => {
				const name = text("edgeName", labelOf(edge.from), labelOf(edge.to), edge.label);
				return (
					<li className={styles.line} key={edge.id}>
						<span>{name}</span>
						{removal(name, { ...diagram, edges: edges.filter(({ id }) => id !== edge.id) })}
					</li>
				);
			})}
		</ul>
	);
}

function NodeForm({ diagram, action, change }: PartProps) {
	const text = useTexts();
	const [kind, setKind] = useState<NodeKind>("service");
	const [label, setLabel] = useState("");
	const [subtitle, setSubtitle] = useState("");
	const submit = async () => {
		const node = { id: freeId("node-", diagram.nodes), kind, label: label.trim(), subtitle };
		if (!(await change({ ...diagram, nodes: [...diagram.nodes, node] }))) return;
		setLabel("");
		setSubtitle("");
	};
	const isFull = diagram.nodes.length >= LIMITS.nodes;
	return (
		<Card className={styles.surfaceCard}>
			<Form aria-label={text("addNode")} onFormSubmit={() => void submit()}>
				<Stack align="stretch" gap="small">
					<TextField label={text("nodeLabel")} max={80} onChange={setLabel} required value={label} />
					<TextField label={text("nodeSubtitle")} max={120} onChange={setSubtitle} value={subtitle} />
					<Choice<NodeKind>
						label={text("nodeKindField")}
						onPick={setKind}
						options={optionsOf(NODE_KINDS, (value) => text("nodeKind", value))}
						value={kind}
					/>
					<AddButton action={action} disabled={label.trim() === "" || isFull} label={text("addNode")} />
				</Stack>
			</Form>
		</Card>
	);
}

function EdgeForm({ diagram, action, change }: PartProps) {
	const text = useTexts();
	const [from, setFrom] = useState<string | null>(null);
	const [to, setTo] = useState<string | null>(null);
	const [label, setLabel] = useState("");
	const { nodes, edges } = diagram;
	const options = nodes.map((node) => ({ value: node.id, label: node.label }));
	// An end can go while the form is open.
	const has = (id: string | null) => nodes.some((node) => node.id === id);
	const submit = async () => {
		if (from === null || to === null) return;
		const edge = { id: freeId("edge-", edges), from, to, label };
		if (await change({ ...diagram, edges: [...edges, edge] })) setLabel("");
	};
	const isReady = has(from) && has(to) && edges.length < LIMITS.edges;
	return (
		<Card className={styles.surfaceCard}>
			<Form aria-label={text("addEdge")} onFormSubmit={() => void submit()}>
				<Stack align="stretch" gap="small">
					<Choice label={text("edgeFrom")} onPick={setFrom} options={options} placeholder="–" value={from} />
					<Choice label={text("edgeTo")} onPick={setTo} options={options} placeholder="–" value={to} />
					<TextField label={text("edgeLabel")} max={80} onChange={setLabel} value={label} />
					<AddButton action={action} disabled={!isReady} label={text("addEdge")} />
				</Stack>
			</Form>
		</Card>
	);
}

type AddButtonProps = { readonly action: Action; readonly label: string; readonly disabled: boolean };

function AddButton({ action, label, disabled }: AddButtonProps) {
	return (
		<Button
			density="compact"
			disabled={disabled}
			hierarchy="secondary"
			iconStart={<AddIcon />}
			pending={action.pending}
			type="submit"
		>
			{label}
		</Button>
	);
}
