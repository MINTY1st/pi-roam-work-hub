import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { it } from "node:test";
import { messages } from "../src/i18n/messages.ts";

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

// CI checks out one commit. These fingerprints are of the 0.5.0 tree (f5f9b2c), not a local Git branch.
const digest = (values: readonly unknown[]) => createHash("sha256").update(JSON.stringify(values)).digest("hex");
const sources = readdirSync(file("src"), { recursive: true, encoding: "utf8" })
	.filter((path) => /\.(?:tsx?|css)$/.test(path))
	.map((path) => `src/${path.replaceAll("\\", "/")}`)
	.sort();

it("T249 the package adds only the thirteen Board, rail and approval sources", () => {
	const added = [
		"domain/board-display.ts",
		"domain/board-moves.ts",
		"domain/rail-logic.ts",
		"web/board-prefs.ts",
		"web/board-commands.ts",
		"web/board-moves.tsx",
		"web/board-display.tsx",
		"web/board-shortcuts.tsx",
		"web/task-list.tsx",
		"web/run-facts.tsx",
		"web/rail-runs.tsx",
		"web/board-extras.module.css",
		"web/run-facts.module.css",
	].map((path) => `src/${path}`);
	assert.deepEqual(
		added.filter((path) => !sources.includes(path)),
		[],
	);
	assert.deepEqual([sources.length, sources.filter((path) => /\.tsx?$/.test(path)).length], [72, 68]);
	assert.equal(
		digest(sources.filter((path) => !added.includes(path))),
		"8a7bf912c59a8b175a0f5e58a8380432697e451a8d0c48b7eecfec1e6e8a8b4b",
	);
});

it("T249 T265 server, worker, contracts, gate, drawers, side panes and hub shell stay byte-for-byte intact", () => {
	const frozen = sources.filter((path) =>
		/^src\/(?:own\.ts|contract[^/]*|(?:server|worker)\/.*|web\/(?:gate-form|detail-drawer|hub-kit|side-pane[^/]*|work-hub-app)\.tsx)$/.test(
			path,
		),
	);
	assert.equal(frozen.length, 25);
	assert.equal(
		digest(frozen.map((path) => [path, read(path)])),
		"e13b9fecc20dc4c93efa7b9f2254972672bd8e025c1ca66c0dc001e7c89172e5",
	);
});

// Keep the 0.5.0 selector exceptions, but grant none to new rules. Commas in :is() do not start selectors.
function exceptions(styles: string, prefix: string) {
	const rules = styles.replaceAll(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{/g);
	return [...rules].flatMap(([, head = ""]) => {
		const rule = head.trim();
		if (/^@|^(?:from|to)$/.test(rule)) return [];
		return rule
			.replaceAll(/\([^()]*\)/g, "()")
			.split(/\s*,\s*/)
			.filter((selector) => !selector.startsWith(prefix));
	});
}

it("T250 new sheets use semantic colors; only the skin and full appearance scopes grow", () => {
	for (const name of ["board-extras", "run-facts"]) {
		const sheet = read(`src/web/${name}.module.css`);
		assert.ok(sheet.trim(), name);
		assert.doesNotMatch(
			sheet,
			/--wh-|!\s*important|url\s*\(|@import|#[a-f\d]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|device-cmyk)\(/i,
		);
	}
	const [standard = "", skin = ""] = read("src/web/work-hub.module.css").split("\n/* The skin */");
	assert.equal(
		createHash("sha256").update(standard).digest("hex"),
		"6e0a642b97b3333587669173fe001d2d47878cedc6a668e4a9ab392d5db5a91e",
	);
	assert.equal(
		digest(exceptions(skin, "[data-hub-skin]")),
		"244d8ae6e31b33332f1c06f5a5d86d334b48579c4479e2fe8d0d679d1a069556",
	);
	assert.equal(
		digest(exceptions(read("src/web/appearance.module.css"), ":root.full")),
		"909da9286c7e39b0bc27c11a90c45a8e90907fc84a021476fd3ea28785d1e33e",
	);
});

it("T251 English and Japanese retain every 0.5.0 key and supply all new labels and commands", () => {
	const additions = `viewField viewBoard viewList display displayChanged sortField sort showPriority showDue showTags
		hideEmptyColumns resetDisplay shortcuts shortcutsNote keyUnassigned keysMove keysOpen keysArrows keysCancel
		movedTo prioritySet dragChip railRuns railMore railRunLabel runFacts factBranch factPr factCi openPrNumber
		openDiff openChecks copyPrUrl checkCounts prShort ciShort chatWidth chatWidthStandard chatWidthWide chatWidthFull
		commandNextTask commandPreviousTask commandNewTask commandFocusSearch commandMoveTaskLeft commandMoveTaskRight
		commandRaisePriority commandLowerPriority commandShowShortcuts commandToggleBoardView commandSwitchChatWidth`.split(
		/\s+/,
	);
	assert.deepEqual(messages.translations.map(({ locale }) => locale).sort(), ["en", "ja"]);
	for (const { locale, messages: labels } of messages.translations) {
		const keys = Object.keys(labels).sort();
		assert.deepEqual(
			additions.filter((key) => !keys.includes(key)),
			[],
			locale,
		);
		assert.equal(
			digest(keys.filter((key) => !additions.includes(key))),
			"9bb06accd751ab55bb102d2d472a9d7fafc5f06e981e14eaf4685f9844696edd",
			locale,
		);
		for (const [key, value] of Object.entries(labels))
			assert.ok(
				typeof value === "function" || (typeof value === "string" && value.trim() !== ""),
				`${locale}: ${key}`,
			);
	}
});

it("T252 the README explains the shortcuts, display, rail, chat width and limits", () => {
	const readme = read("README.md");
	const features = section(readme, "## What it has");
	const feature = (name: string) => features.split(`- **${name}.** `)[1]?.split("\n")[0] ?? "";
	for (const key of ["j", "k", "Enter", "c", "/", "[", "]", "p", "?"])
		assert.ok(feature("Keyboard").includes(`\`${key}\``), key);
	assert.match(feature("Keyboard"), /change.*Pi Roam.*settings/i);
	assert.match(feature("Drag and drop"), /never starts a pipeline/i);
	assert.match(feature("List and display"), /sort/i);
	assert.match(feature("In the rail"), /owner.*five active/i);
	assert.match(feature("Chat width"), /only.*All of Pi Roam/i);
	assertLimits(section(readme, "## Limitations"));
});

it("T252 the same three screenshots no longer show the 0.5.0 screens", () => {
	const previous = {
		board: "a7520a349b5bfa0b59ef8a739f46aa4d8e79bd7eb92c6823b1ccb3dfc6431ba3",
		drawer: "9c609b41dd163510d8bb9c6601a11e4b949e2f7018749c6ae8447b1319dc85ab",
		gates: "4bad9ed9f70b9f48848ffcf93ba74c9a80f7f710f62d5d47720e56220e0d8089",
	};
	for (const [name, hash] of Object.entries(previous)) {
		const image = readFileSync(file(`docs/screenshots/${name}.png`));
		assert.notEqual(createHash("sha256").update(image).digest("hex"), hash, name);
	}
});

it("T264 the original page and Chromium cases still exercise the 0.5.0 defaults unmodified", () => {
	const pages = [
		"appearance-ui",
		"first-use",
		"inbox-ui",
		"jira-ui",
		"managed-ui",
		"side-pane-ui",
		"step2a-ui",
		"web",
	];
	const browsers = ["", "-first-use", "-jira-ui", "-side-pane", "-skin-chat", "-skin-hub", "-skin", "-step2a"];
	const tests = [
		...pages.map((name) => `test/${name}.test.tsx`),
		...browsers.map((suffix) => `test/browser${suffix}.test.ts`),
	].sort();
	assert.equal(
		digest(tests.map((path) => [path, read(path)])),
		"974c7d5f5d8c9fde3299137b2c4de33d70cc469a6bcefcfc35cc64dfa62839f5",
	);
});
