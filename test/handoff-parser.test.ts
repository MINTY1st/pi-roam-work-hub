import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHandoff } from "../src/domain/handoff-parser.ts";

test("T014 the specs, tasks and decisions under English and Japanese headings, and check lists anywhere", () => {
	const english = parseHandoff(
		[
			"People leave the checkout.",
			"- [ ] Ask support",
			"",
			"## Specs",
			"- Guest checkout: Email only",
			"* Retry a payment",
			"## Tasks",
			"1. Draw the page",
			"- [x] Pick a name",
			"## Decisions",
			"- Use one page",
			"## Links",
			"- https://example.com/a",
			"```",
			"- [ ] not a task",
			"```",
		].join("\r\n"),
	);
	assert.deepEqual(english, {
		background: "People leave the checkout.\n\n## Links\n- https://example.com/a\n```\n- [ ] not a task\n```",
		specs: [
			{ title: "Guest checkout", detail: "Email only" },
			{ title: "Retry a payment", detail: "" },
		],
		tasks: [
			{ title: "Ask support", done: false },
			{ title: "Draw the page", done: false },
			{ title: "Pick a name", done: true },
		],
		adrs: [{ title: "Use one page", decision: "" }],
	});
	const japanese = parseHandoff(
		"## 仕様\n・検索：全文を対象\n### タスク\n- [ ] 画面を作る\n- 試験する\n# 判断\n- SQLite を使う",
	);
	assert.deepEqual(japanese.specs, [{ title: "検索", detail: "全文を対象" }]);
	assert.deepEqual(
		japanese.tasks.map(({ title }) => title),
		["画面を作る", "試験する"],
	);
	assert.deepEqual(japanese.adrs, [{ title: "SQLite を使う", decision: "" }]);
	assert.equal(japanese.background, "");
	for (const heading of ["## Requirements", "## requirements:", "### Specifications", "## 確定仕様", "## 要件"])
		assert.equal(parseHandoff(`${heading}\n- One`).specs.length, 1, heading);
	for (const heading of ["## Action Items", "## Todo", "## 作業"])
		assert.deepEqual(parseHandoff(`${heading}\n- One`).tasks, [{ title: "One", done: false }], heading);
	for (const heading of ["## ADR", "## ADRs", "## 判断ログ", "## 決定事項"])
		assert.equal(parseHandoff(`${heading}\n- One`).adrs.length, 1, heading);
	const long = parseHandoff(`## Specs\n- ${"x".repeat(200)}`).specs[0];
	assert.equal(long?.title.length, 160);
	assert.equal(long?.detail, "x".repeat(200), "nothing of a long line is lost");
});

test("T015 plain text becomes the background and one first task", () => {
	const text = "Customers ask for a CSV export. It should hold a month of orders.\n\nFinance needs it.";
	const plain = parseHandoff(text);
	assert.equal(plain.background, text);
	assert.deepEqual(plain.tasks, [{ title: "Customers ask for a CSV export.", done: false }]);
	assert.deepEqual([plain.specs, plain.adrs], [[], []]);
	assert.equal(parseHandoff("検索を速くしたい。今は3秒かかる。").tasks[0]?.title, "検索を速くしたい。");
	assert.equal(parseHandoff("y".repeat(400)).tasks[0]?.title.length, 160);
	assert.equal(parseHandoff("# Export\n\nAs CSV").tasks[0]?.title, "Export");
	assert.equal(parseHandoff("## Specs\n- Fast search").tasks[0]?.title, "Fast search");
	assert.deepEqual(parseHandoff(" \n ").tasks, []);
});
