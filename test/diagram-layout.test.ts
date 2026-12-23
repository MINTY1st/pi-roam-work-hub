import assert from "node:assert/strict";
import { test } from "node:test";
import { type DiagramLayout, layoutDiagram } from "../src/domain/diagram-layout.ts";
import type { DiagramDirection } from "../src/own.ts";

const draw = (direction: DiagramDirection, ids: string, links: readonly string[]): DiagramLayout =>
	layoutDiagram({
		title: "",
		direction,
		nodes: [...ids].map((id) => ({ id, label: id, subtitle: "", kind: "service" })),
		edges: links.map((link) => ({ id: link, from: link.charAt(0), to: link.charAt(1), label: "" })),
	});

/** Every node lies inside the picture and touches no other; every path is one finite cubic curve. */
function assertDrawable(layout: DiagramLayout): void {
	const [left, top, width, height] = layout.viewBox.split(" ").map(Number);
	assert.ok(left === 0 && top === 0 && width === layout.width && height === layout.height);
	for (const [index, box] of layout.nodes.entries()) {
		assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= layout.width && box.y + box.height <= layout.height);
		for (const other of layout.nodes.slice(index + 1)) {
			const apart =
				box.x + box.width <= other.x ||
				other.x + other.width <= box.x ||
				box.y + box.height <= other.y ||
				other.y + other.height <= box.y;
			assert.ok(apart, `${box.node.id} overlaps ${other.node.id}`);
		}
	}
	for (const { path } of layout.edges) {
		assert.match(path, /^M -?[\d.]+ -?[\d.]+ C( -?[\d.]+){6}$/);
		const numbers = path.match(/-?[\d.]+/g)?.map(Number) ?? [];
		assert.ok(
			numbers.every((value, index) => value >= 0 && value <= (index % 2 === 0 ? layout.width : layout.height)),
		);
	}
}

const placed = (layout: DiagramLayout, id: string) => {
	const box = layout.nodes.find(({ node }) => node.id === id);
	assert.ok(box !== undefined, id);
	return box;
};

test("T006 left to right: each node stands right of what leads to it, with curves between", () => {
	const layout = draw("lr", "abcd", ["ab", "ac", "bd", "cd", "ad"]);
	assertDrawable(layout);
	assert.ok(placed(layout, "a").x < placed(layout, "b").x);
	assert.equal(placed(layout, "b").x, placed(layout, "c").x);
	assert.ok(placed(layout, "c").x < placed(layout, "d").x);
	assert.equal(layout.edges.length, 5);
	const first = placed(layout, "a");
	assert.ok(layout.edges[0]?.path.startsWith(`M ${first.x + first.width} ${first.y + first.height / 2} C`));
});

test("T007 top to bottom: each node stands below what leads to it; no nodes is an empty picture", () => {
	const layout = draw("tb", "abc", ["ab", "ac"]);
	assertDrawable(layout);
	assert.ok(placed(layout, "a").y < placed(layout, "b").y);
	assert.equal(placed(layout, "b").y, placed(layout, "c").y);
	assert.notEqual(placed(layout, "b").x, placed(layout, "c").x);
	const empty = draw("tb", "", []);
	assert.deepEqual([empty.nodes, empty.edges, empty.width, empty.height], [[], [], 0, 0]);
	assert.equal(empty.viewBox, "0 0 0 0");
});

test("T008 cycles and loops end, and give the same picture each time", () => {
	for (const direction of ["lr", "tb"] as const) {
		const layout = draw(direction, "abc", ["ab", "bc", "ca", "bb"]);
		assertDrawable(layout);
		assert.equal(layout.nodes.length, 3);
		assert.equal(layout.edges.length, 4);
		assert.equal(new Set(layout.edges.map(({ path }) => path)).size, 4);
		assert.deepEqual(draw(direction, "abc", ["ab", "bc", "ca", "bb"]), layout);
		assertDrawable(draw(direction, "ab", ["ab", "ba", "aa"]));
	}
	assertDrawable(draw("lr", "abcdefgh", ["ab", "ba", "cd", "dc", "ef", "fg", "ge", "hh"]));
});
