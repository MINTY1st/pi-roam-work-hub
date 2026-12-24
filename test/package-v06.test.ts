// What release 0.6.0 publishes, and what it left alone.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { it } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (name: string) => readFileSync(`${ROOT}${name}`, "utf8");
const sources = readdirSync(`${ROOT}src`, { recursive: true, withFileTypes: true })
	.filter((entry) => entry.isFile())
	.map((entry) => `${entry.parentPath}/${entry.name}`.replaceAll("\\", "/").slice(ROOT.length))
	.toSorted();
const isCode = (path: string) => /\.tsx?$/.test(path);
const code = () => sources.filter(isCode).map(read).join("\n");
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const section = (file: string, name: string) => read(file).split(`\n## ${name}\n`)[1]?.split("\n## ")[0] ?? "";

const COMMANDS = [
	...["NextTask", "PreviousTask", "MoveTaskLeft", "MoveTaskRight", "RaisePriority", "LowerPriority"],
	...["NewTask", "FocusSearch", "ShowShortcuts", "ToggleBoardView", "SwitchChatWidth"],
];

it("T216 no source listens to the page's keys by itself, and each command is registered once under the hub's name", async () => {
	assert.doesNotMatch(code(), /addEventListener\(\s*["'`]key(?:down|up|press)|\b(?:document|window)\.onkey/);
	const english = read("src/i18n/messages.ts");
	const chrome = read("src/web/hub-chrome.tsx") + read("src/web/board-commands.ts");
	for (const name of COMMANDS) {
		const [, body = "", ...again] = code().split(new RegExp(`export const ${name}: Command = \\{`));
		assert.deepEqual(again, [], name);
		assert.match(body, /^\s*id: workHubPlugin\.id\("[\w-]+"\)/, name);
		const [, title = ""] = body.match(/title: messages\.message\("(\w+)"\)/) ?? [];
		assert.match(english, new RegExp(`\\n\\t${title}: "Work Hub: `), name);
		assert.ok(chrome.includes(name), name);
	}
});

it("T248 the release has one version, and the changelog tells what is new, what it can't do, and that no data moves", () => {
	const lock = JSON.parse(read("package-lock.json"));
	const versions = [JSON.parse(read("package.json")).version, lock.version, lock.packages[""].version];
	assert.deepEqual([...versions, JSON.parse(read("plugin.json")).version], Array(4).fill("0.6.0"));
	const [, first = ""] = read("CHANGELOG.md").split(/\n## /);
	assert.match(first, /^\[0\.6\.0\] - 2026-12-25\n/);
	const part = (name: string) => first.split(`\n### ${name}\n`)[1]?.split("\n### ")[0] ?? "";
	for (const words of [/keyboard/i, /drag/i, /List/, /Display/, /coding rail/, /chat width/i, /branch.*pull request/i])
		assert.match(part("Added"), words);
	for (const words of [/mouse/, /within a column/, /github\.com/, /five/]) assert.match(part("Limitations"), words);
	assert.match(first, /no data migration/i);
});

const ADDED = [
	...["src/domain/board-display.ts", "src/domain/board-moves.ts", "src/domain/rail-logic.ts"],
	...["src/web/board-commands.ts", "src/web/board-display.tsx", "src/web/board-extras.module.css"],
	...["src/web/board-moves.tsx", "src/web/board-prefs.ts", "src/web/board-shortcuts.tsx", "src/web/rail-runs.tsx"],
	...["src/web/run-facts.module.css", "src/web/run-facts.tsx", "src/web/task-list.tsx"],
];
const FROZEN = /^src\/(?:own\.ts|contract(?:\.server)?\.ts|(?:server|worker)\/.*|web\/gate-form\.tsx)$/;

it("T249 thirteen sources are new, and the contract, the server, the tools and the gate's form are those of 0.5.0", () => {
	assert.deepEqual([sources.length, sources.filter(isCode).length], [72, 68]);
	assert.deepEqual(
		ADDED.filter((path) => !sources.includes(path)),
		[],
	);
	const frozen = sources.filter((path) => FROZEN.test(path));
	assert.equal(frozen.length, 19);
	const together = frozen.map((path) => `${path}\0${read(path)}\0`).join("");
	assert.equal(sha256(together), "8ab7d9a403e6b421c6821e43370ca6fb8bbb1b4f96227be46eed4b4c99684b80");
});

it("T250 the new stylesheets take every colour from the design system and nothing from elsewhere", () => {
	for (const file of ["board-extras", "run-facts"]) {
		const styles = read(`src/web/${file}.module.css`).replaceAll(/\/\*[\s\S]*?\*\//g, "");
		assert.doesNotMatch(
			styles,
			/--wh-|!\s*important|url\s*\(|@import|#[a-f\d]{3,8}\b|\b(?:rgb|hsl|oklch|lab)a?\(/i,
			file,
		);
	}
});

const NEW_KEYS = [
	...["chatWidth", "chatWidthStandard", "chatWidthWide", "chatWidthFull"],
	...["switchChatWidth", "commandNextTask", "commandPreviousTask", "commandNewTask"],
	...["commandSearch", "commandMoveLeft", "commandMoveRight", "movedTo"],
	...["commandRaisePriority", "commandLowerPriority", "prioritySet", "commandShortcuts"],
	...["commandToggleView", "viewField", "viewBoard", "viewList"],
	...["display", "displayChanged", "sortField", "sort"],
	...["showPriority", "showDue", "showTags", "hideEmptyColumns"],
	...["resetDisplay", "shortcuts", "shortcutStep", "shortcutAround"],
	...["shortcutOpen", "shortcutClose", "shortcutColumn", "shortcutPriority"],
	...["shortcutList", "shortcutUnset", "shortcutsNote", "runFacts"],
	...["factBranch", "factPr", "factCi", "openPrNumber"],
	...["openDiff", "openChecks", "copyPrUrl", "checkCounts"],
	...["ciShort", "railRuns", "railMore", "railRunLabel"],
];
const keysOf = (file: string) => {
	const [, body = ""] = read(file).split(/\nconst english = \{\n|\nexport const japanese: WorkHubMessages = \{\n/);
	const [entries = ""] = body.split("\n}");
	return [...entries.matchAll(/^\t(\w+)[:,]/gm)].map(([, key = ""]) => key).toSorted();
};

it("T251 both languages have the same texts, all those of 0.5.0 among them, and a translation of each new one", () => {
	const english = keysOf("src/i18n/messages.ts");
	assert.deepEqual(keysOf("src/i18n/messages-ja.ts"), english);
	assert.deepEqual(
		NEW_KEYS.filter((key) => !english.includes(key)),
		[],
	);
	const before = english.filter((key) => !NEW_KEYS.includes(key));
	assert.equal(sha256(before.join("\n")), "c5e5c1826ca1f71f22acb5f9d02e44bc9bb9deee71b8963772102ddfc01a141a");
});

it("T252 the README tells of what is new and of its limits, with the same three screenshots", () => {
	const features = section("README.md", "What it has");
	const told = (name: string) => features.split("\n").find((line) => line.startsWith(`- **${name}.** `)) ?? "";
	for (const key of ["`j`", "`k`", "`Enter`", "`c`", "`/`", "`[`", "`]`", "`p`", "`?`"])
		assert.ok(told("Keyboard").includes(key), key);
	assert.match(told("Keyboard"), /settings/);
	assert.match(told("Drag and drop"), /never starts a pipeline/);
	assert.match(told("List and display"), /List[^\n]*Display/);
	assert.match(told("In the rail"), /owner[^\n]*five/);
	assert.match(told("Chat width"), /All of Pi Roam/);
	const limits = section("README.md", "Limitations");
	for (const words of [/mouse/, /within a column/, /github\.com/, /five/]) assert.match(limits, words);
	assert.deepEqual(readdirSync(`${ROOT}docs/screenshots`).toSorted(), ["board.png", "drawer.png", "gates.png"]);
});
