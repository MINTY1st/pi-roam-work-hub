// Where a diagram's nodes stand and how its edges run: layers by what leads to what, and one cubic curve per edge.
// Pure: the same diagram has the same picture.

import type { Diagram, DiagramEdge, DiagramNode } from "../own.ts";

export interface PlacedNode {
	readonly node: DiagramNode;
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}

export interface PlacedEdge {
	readonly edge: DiagramEdge;
	/** An SVG path: `M x y C x y x y x y`. */
	readonly path: string;
	readonly labelX: number;
	readonly labelY: number;
}

export interface DiagramLayout {
	readonly nodes: readonly PlacedNode[];
	readonly edges: readonly PlacedEdge[];
	readonly width: number;
	readonly height: number;
	readonly viewBox: string;
}

interface Point {
	readonly x: number;
	readonly y: number;
}

const NODE_WIDTH = 184;
const NODE_HEIGHT = 76;
const LAYER_GAP = 88;
const ROW_GAP = 32;
/** Room around the nodes; a returning edge bends into it by `BEND`. */
const MARGIN = 56;
const BEND = 48;

/** Each node's layer: one after the last that leads to it. A cycle is broken at its first node as written. */
function layersOf({ nodes, edges }: Diagram): DiagramNode[][] {
	const layerOf = new Map<string, number>();
	const leading = (id: string) => edges.filter(({ from, to }) => to === id && from !== id).map(({ from }) => from);
	const layers: DiagramNode[][] = [];
	let waiting = [...nodes];
	while (waiting.length > 0) {
		const free = waiting.filter(({ id }) => leading(id).every((from) => layerOf.has(from)));
		const next = free.length > 0 ? free : waiting.slice(0, 1);
		const found = next.map((node) => ({
			node,
			layer: Math.max(-1, ...leading(node.id).map((from) => layerOf.get(from) ?? -1)) + 1,
		}));
		for (const { node, layer } of found) {
			layerOf.set(node.id, layer);
			const row = layers[layer] ?? [];
			row.push(node);
			layers[layer] = row;
		}
		waiting = waiting.filter(({ id }) => !layerOf.has(id));
	}
	return layers;
}

/** The nodes' boxes, each layer centred on the widest. */
function placeNodes(layers: readonly DiagramNode[][], isAcross: boolean): PlacedNode[] {
	const along = (isAcross ? NODE_WIDTH : NODE_HEIGHT) + LAYER_GAP;
	const beside = (isAcross ? NODE_HEIGHT : NODE_WIDTH) + ROW_GAP;
	const most = Math.max(...layers.map((row) => row.length));
	return layers.flatMap((row, layer) =>
		row.map((node, index) => {
			const main = MARGIN + layer * along;
			const cross = MARGIN + (index + (most - row.length) / 2) * beside;
			const place = isAcross ? { x: main, y: cross } : { x: cross, y: main };
			return { node, ...place, width: NODE_WIDTH, height: NODE_HEIGHT };
		}),
	);
}

/** From the side that faces the next layer to the side that faces the last one. */
function forwardCurve(from: PlacedNode, to: PlacedNode, isAcross: boolean): [Point, Point, Point, Point] {
	if (isAcross) {
		const start = { x: from.x + from.width, y: from.y + from.height / 2 };
		const end = { x: to.x, y: to.y + to.height / 2 };
		const middle = (start.x + end.x) / 2;
		return [start, { x: middle, y: start.y }, { x: middle, y: end.y }, end];
	}
	const start = { x: from.x + from.width / 2, y: from.y + from.height };
	const end = { x: to.x + to.width / 2, y: to.y };
	const middle = (start.y + end.y) / 2;
	return [start, { x: start.x, y: middle }, { x: end.x, y: middle }, end];
}

/** An edge that returns, stays in its layer or is a loop: out of one free side and back into the same side. */
function returningCurve(from: PlacedNode, to: PlacedNode, isAcross: boolean): [Point, Point, Point, Point] {
	const shift = 16;
	if (isAcross) {
		const start = { x: from.x + from.width / 2 + shift, y: from.y + from.height };
		const end = { x: to.x + to.width / 2 - shift, y: to.y + to.height };
		const low = Math.max(start.y, end.y) + BEND;
		return [start, { x: start.x + shift, y: low }, { x: end.x - shift, y: low }, end];
	}
	const start = { x: from.x + from.width, y: from.y + from.height / 2 + shift };
	const end = { x: to.x + to.width, y: to.y + to.height / 2 - shift };
	const far = Math.max(start.x, end.x) + BEND;
	return [start, { x: far, y: start.y + shift }, { x: far, y: end.y - shift }, end];
}

function placeEdge(edge: DiagramEdge, from: PlacedNode, to: PlacedNode, isAcross: boolean): PlacedEdge {
	const isForward = isAcross ? to.x > from.x : to.y > from.y;
	const curve = (isForward ? forwardCurve : returningCurve)(from, to, isAcross);
	const [start, bendOut, bendIn, end] = curve;
	const middle = (axis: "x" | "y") => (start[axis] + 3 * bendOut[axis] + 3 * bendIn[axis] + end[axis]) / 8;
	const points = [bendOut, bendIn, end].map((point) => `${point.x} ${point.y}`).join(" ");
	return { edge, path: `M ${start.x} ${start.y} C ${points}`, labelX: middle("x"), labelY: middle("y") };
}

/** The picture of a diagram that `diagramProblem` accepts. */
export function layoutDiagram(diagram: Diagram): DiagramLayout {
	if (diagram.nodes.length === 0) return { nodes: [], edges: [], width: 0, height: 0, viewBox: "0 0 0 0" };
	const isAcross = diagram.direction === "lr";
	const nodes = placeNodes(layersOf(diagram), isAcross);
	const byId = new Map(nodes.map((placed) => [placed.node.id, placed]));
	const edges = diagram.edges.flatMap((edge) => {
		const from = byId.get(edge.from);
		const to = byId.get(edge.to);
		return from === undefined || to === undefined ? [] : [placeEdge(edge, from, to, isAcross)];
	});
	const width = Math.max(...nodes.map((placed) => placed.x + placed.width)) + MARGIN;
	const height = Math.max(...nodes.map((placed) => placed.y + placed.height)) + MARGIN;
	return { nodes, edges, width, height, viewBox: `0 0 ${width} ${height}` };
}
