import assert from "node:assert/strict";
import { test } from "node:test";
import {
	diagramProblem,
	isBriefId,
	isDateRange,
	isHttpsUrl,
	isIsoDate,
	isSessionId,
	projectBrief,
} from "../src/domain/domain.ts";
import type { Diagram, DiagramEdge, DiagramNode, Project } from "../src/own.ts";
import { BAD_BRIEF_IDS } from "./brief-ids.ts";

test("T001 a PR link is an https URL of at most 500 characters", () => {
	assert.equal(isHttpsUrl("https://github.com/acme/app/pull/12"), true);
	assert.equal(isHttpsUrl(`https://example.com/${"a".repeat(480)}`), true);
	for (const refused of [
		"http://example.com/pull/1",
		"javascript:alert(1)",
		"data:text/html,<p>x</p>",
		"/acme/app/pull/12",
		"pull/12",
		"https://",
		"https:example.com",
		" https://example.com",
		"https://example.com/a b",
		"https://user:pass@example.com/", // pots-secret-allow
		"",
		`https://example.com/${"a".repeat(481)}`,
	])
		assert.equal(isHttpsUrl(refused), false, refused);
});

test("T002 a date is a real calendar day, and a range does not run backwards", () => {
	for (const real of ["2026-12-23", "2024-02-29", "2026-01-31"]) assert.equal(isIsoDate(real), true, real);
	for (const refused of [
		"2026-02-30",
		"2025-02-29",
		"2026-13-01",
		"2026-00-10",
		"2026-1-2",
		"2026/01/02",
		"",
		"today",
	])
		assert.equal(isIsoDate(refused), false, refused);
	assert.equal(isDateRange("2026-01-01", "2026-01-01"), true);
	assert.equal(isDateRange("2026-01-01", null), true);
	assert.equal(isDateRange(null, "2026-01-01"), true);
	assert.equal(isDateRange("2026-01-02", "2026-01-01"), false);
});

test("T003 a session id is 1 to 128 letters, digits, hyphens or underscores", () => {
	for (const good of ["a", "0192f0c1-7a2b-7c3d_X", "s".repeat(128)]) assert.equal(isSessionId(good), true, good);
	for (const refused of ["", " ", "a b", "a/b", "../a", "a\nb", "a\n", "a\u0000", "é", "s".repeat(129)])
		assert.equal(isSessionId(refused), false, JSON.stringify(refused));
});

test("T081 a brief's ID is 3 to 64 letters, digits, dots, hyphens or underscores, a letter or digit first", () => {
	for (const good of ["ABC", "abc-01", "1.2_3", "a--", "x".repeat(64)]) assert.equal(isBriefId(good), true, good);
	for (const refused of BAD_BRIEF_IDS) assert.equal(isBriefId(refused), false, JSON.stringify(refused));
});

const node = (id: string): DiagramNode => ({ id, label: id.toUpperCase(), subtitle: "", kind: "service" });
const edge = (id: string, from: string, to: string): DiagramEdge => ({ id, from, to, label: "" });
const diagram = (nodes: DiagramNode[], edges: DiagramEdge[]): Diagram => ({ title: "", direction: "lr", nodes, edges });

test("T004 a diagram has unique nodes, edges between them, and at most 30 nodes and 60 edges", () => {
	const nodes = Array.from({ length: 30 }, (_, i) => node(`n${i}`));
	const edges = Array.from({ length: 60 }, (_, i) => edge(`e${i}`, "n0", `n${i % 30}`));
	assert.equal(diagramProblem(diagram([], [])), undefined);
	assert.equal(diagramProblem(diagram(nodes, edges)), undefined);
	assert.equal(diagramProblem(diagram([node("a")], [edge("e", "a", "a")])), undefined);
	assert.match(diagramProblem(diagram([node("a"), node("a")], [])) ?? "", /node "a" twice/);
	assert.match(diagramProblem(diagram([node("a/b")], [])) ?? "", /node id/);
	assert.match(diagramProblem(diagram([node("a")], [edge("e", "a", "gone")])) ?? "", /"gone"/);
	assert.match(diagramProblem(diagram([node("a")], [edge("e", "gone", "a")])) ?? "", /"gone"/);
	assert.match(
		diagramProblem(diagram([node("a")], [edge("e", "a", "a"), edge("e", "a", "a")])) ?? "",
		/edge "e" twice/,
	);
	assert.match(diagramProblem(diagram([...nodes, node("more")], [])) ?? "", /30 nodes/);
	assert.match(diagramProblem(diagram(nodes, [...edges, edge("more", "n0", "n1")])) ?? "", /60 edges/);
});

const PROJECT = {
	title: "Checkout\n# not a heading",
	summary: "One page",
	background: "Carts are lost.\n\nWe want fewer steps.",
	status: "active",
	specs: [
		{ specId: "s1", title: "Guest checkout", detail: "No account.\nEmail only." },
		{ specId: "s2", title: "Retry a payment", detail: "" },
	],
	adrs: [
		{
			adrId: "a1",
			title: "Use one page",
			status: "accepted",
			context: "Three steps today",
			decision: "One page",
			rationale: "Fewer exits",
			alternatives: "",
			updatedAtMs: 1,
		},
	],
} satisfies Partial<Project>;

test("T005 a project's brief is the same Markdown for the same project, and a title can't add structure", () => {
	const brief = [
		"# Checkout \\# not a heading",
		"",
		"Status: active",
		"",
		"One page",
		"",
		"## Background",
		"",
		"Carts are lost.",
		"",
		"We want fewer steps.",
		"",
		"## Specs",
		"",
		"- **Guest checkout**: No account. Email only.",
		"- **Retry a payment**",
		"",
		"## Decisions",
		"",
		"### Use one page (accepted)",
		"",
		"- Context: Three steps today",
		"- Decision: One page",
		"- Rationale: Fewer exits",
		"",
	].join("\n");
	assert.equal(projectBrief(PROJECT), brief);
	assert.equal(projectBrief(structuredClone(PROJECT)), brief);
	const empty = projectBrief({ ...PROJECT, title: "<img src=x>", summary: "", background: "", specs: [], adrs: [] });
	assert.equal(empty, "# \\<img src=x\\>\n\nStatus: active\n");
});
