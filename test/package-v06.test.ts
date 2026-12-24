import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { it } from "node:test";

const file = (path: string) => new URL(`../${path}`, import.meta.url);
const read = (path: string) => (existsSync(file(path)) ? readFileSync(file(path), "utf8") : "");
const section = (text: string, heading: string) => text.split(`\n${heading}\n`)[1]?.split("\n##")[0] ?? "";

function assertLimits(text: string) {
	for (const limit of [/mouse only/i, /no reordering/i, /github\.com`? only/i, /rail[^\n]+five/i, /worktree/i])
		assert.match(text, limit);
}

it("T248 all manifests and the first release notes describe 0.6.0, its new controls and limits", () => {
	const lock = JSON.parse(read("package-lock.json"));
	assert.deepEqual(
		[
			JSON.parse(read("package.json")).version,
			lock.version,
			lock.packages[""].version,
			JSON.parse(read("plugin.json")).version,
		],
		Array(4).fill("0.6.0"),
	);
	const notes = read("CHANGELOG.md").split("\n## ")[1] ?? "";
	assert.match(notes, /^\[0\.6\.0\] - 2026-12-25\n/);
	for (const feature of [/keyboard/i, /drag/i, /list.*display/i, /rail/i, /chat width/i, /branch.*PR/])
		assert.match(section(notes, "### Added"), feature);
	assertLimits(section(notes, "### Limitations"));
	assert.match(notes, /no (?:server )?data migration/i);
});
