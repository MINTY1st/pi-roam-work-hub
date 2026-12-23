// A project's diagram as SVG, drawn by React: every label is text, never markup.

import { useId } from "react";
import { layoutDiagram, type PlacedEdge, type PlacedNode } from "../domain/diagram-layout.ts";
import type { Diagram } from "../own.ts";
import { useTexts } from "./hub-kit.tsx";
import styles from "./work-hub.module.css";

/** What fits in a node, in Latin letters; one of Japanese, Chinese or Korean takes the room of two. */
const ROOM = 24;

/** SVG text does not wrap: a long one is cut in the drawing, and whole in the list beside it. */
function short(label: string): string {
	let room = ROOM;
	let fitting = "";
	for (const letter of label) {
		room -= /[\u1100-\uffdc]|[\u{1f000}-\u{3ffff}]/u.test(letter) ? 2 : 1;
		if (room < 0) return `${fitting}…`;
		fitting += letter;
	}
	return label;
}

export function DiagramSvg({ diagram, name }: { readonly diagram: Diagram; readonly name: string }) {
	const text = useTexts();
	const id = useId();
	const layout = layoutDiagram(diagram);
	const arrow = `${id}-arrow`;
	return (
		<div className={styles.diagram}>
			<svg
				aria-describedby={`${id}-summary`}
				aria-label={name}
				height={layout.height}
				role="img"
				viewBox={layout.viewBox}
				width={layout.width}
			>
				<title>{name}</title>
				<desc id={`${id}-summary`}>{text("diagramSummary", diagram.nodes.length, diagram.edges.length)}</desc>
				<defs>
					<marker id={arrow} markerHeight="8" markerWidth="8" orient="auto-start-reverse" refX="8" refY="4">
						<path className={styles.arrow} d="M 0 0 L 8 4 L 0 8 z" />
					</marker>
				</defs>
				{layout.edges.map((placed) => (
					<EdgeShape arrow={arrow} key={placed.edge.id} placed={placed} />
				))}
				{layout.nodes.map((placed) => (
					<NodeShape key={placed.node.id} placed={placed} />
				))}
			</svg>
		</div>
	);
}

function EdgeShape({ placed, arrow }: { readonly placed: PlacedEdge; readonly arrow: string }) {
	return (
		<g data-hub-edge={placed.edge.id}>
			<path className={styles.edge} d={placed.path} markerEnd={`url(#${arrow})`} />
			{placed.edge.label === "" ? null : (
				<text className={styles.edgeLabel} textAnchor="middle" x={placed.labelX} y={placed.labelY - 6}>
					{short(placed.edge.label)}
				</text>
			)}
		</g>
	);
}

function NodeShape({ placed }: { readonly placed: PlacedNode }) {
	const text = useTexts();
	const { node, x: left, y: top, width, height } = placed;
	return (
		<g data-hub-node={node.id} data-kind={node.kind}>
			<rect className={styles.node} height={height} rx="8" width={width} x={left} y={top} />
			<text className={styles.nodeKind} x={left + 12} y={top + 17}>
				{text("nodeKind", node.kind)}
			</text>
			<text className={styles.nodeLabel} x={left + 12} y={top + 35}>
				{short(node.label)}
			</text>
			{node.subtitle === "" ? null : (
				<text className={styles.nodeSubtitle} x={left + 12} y={top + 51}>
					{short(node.subtitle)}
				</text>
			)}
		</g>
	);
}
