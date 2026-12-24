// The published package and the workflows that check and publish it, as their files say.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, posix, relative } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
/** A file's text; "" when there is none, for the assertion on it to say so. */
const read = (name: string) => (existsSync(`${ROOT}${name}`) ? readFileSync(`${ROOT}${name}`, "utf8") : "");
const manifest = JSON.parse(read("package.json"));
const ci = read(".github/workflows/ci.yml");
const publish = read(".github/workflows/publish.yml");

/** Asserts that `steps` all stand in `text`, in this order. */
function assertInOrder(text: string, steps: readonly string[]): void {
	const places = steps.map((step) => text.indexOf(step));
	assert.equal(places.includes(-1), false, `${steps[places.indexOf(-1)]} is missing`);
	assert.deepEqual(
		places,
		places.toSorted((first, second) => first - second),
	);
}

/** Every file under `folder`, by its path from the repository; none when there is no such folder. */
function filesUnder(folder: string): string[] {
	if (!existsSync(join(ROOT, folder))) return [];
	return readdirSync(join(ROOT, folder), { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map((entry) => relative(ROOT, join(entry.parentPath, entry.name)).replaceAll("\\", "/"));
}

const EXPORTS = { "./contract": "./src/contract.ts", "./contract/server": "./src/contract.server.ts" };

/** What is published beside the sources; npm adds `package.json` by itself. */
const PUBLISHED_BESIDE = ["plugin.json", "README.md", "CHANGELOG.md", "LICENSE"];
const everythingPublished = () => [...filesUnder("src"), ...PUBLISHED_BESIDE, "package.json"].toSorted();

/** What npm would publish, by path. */
function packed(): string[] {
	const answer = execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
		cwd: ROOT,
		encoding: "utf8",
		stdio: ["ignore", "pipe", "ignore"],
	});
	return JSON.parse(answer)[0].files.map(({ path }: { path: string }) => path);
}

it("T048 has one version everywhere, exports its contracts alone, and needs nothing at run time", () => {
	const lock = JSON.parse(read("package-lock.json"));
	const { version } = manifest;
	assert.deepEqual(
		[lock.version, lock.packages[""].version, JSON.parse(read("plugin.json")).version],
		[version, version, version],
	);
	assert.equal(read("CHANGELOG.md").includes(`\n## [${version}]`), true, "the changelog has this version");
	assert.deepEqual(manifest.exports, EXPORTS);
	assert.equal(manifest.dependencies, undefined);
});

it("T049 packs every source file, the manifest, the README, the changelog and the license, and nothing else", () => {
	assert.deepEqual(manifest.files.toSorted(), ["src", ...PUBLISHED_BESIDE].toSorted());
	assert.deepEqual(packed().toSorted(), everythingPublished());
});

it("T050 checks with read access only, and publishes what it verified, from the owner's v* tags, without a token", () => {
	assert.match(
		ci,
		/^on:\n {2}pull_request:\n {2}push:\n {4}branches:\n {6}- main\n\npermissions:\n {2}contents: read\n/m,
	);
	assert.doesNotMatch(ci, /secrets\.|id-token|contents: write/);
	const checks = ["npm ci --ignore-scripts", "npm run check", "npm test", "npm run test:page"];
	assertInOrder(ci, checks);

	assert.match(publish, /^on:\n {2}push:\n {4}tags:\n {6}- 'v\*'\n\npermissions:\n {2}contents: read\n/m);
	assert.equal(publish.match(/if: github\.actor == github\.repository_owner/g)?.length, 3);
	const [verifying = "", rest = ""] = publish.split("\n  publish:\n");
	const [publishing = "", releasing = ""] = rest.split("\n  release:\n");
	assertInOrder(verifying, ["node scripts/release-guard.mjs", ...checks, "npm pack --ignore-scripts"]);
	assert.match(publishing, /needs: verify\n/);
	assert.match(publishing, /id-token: write/);
	assert.match(publishing, /npm publish .*--access public --provenance --ignore-scripts/);
	assert.match(releasing, /needs: publish\n/);
	assert.doesNotMatch(verifying + releasing, /id-token/);
	assert.doesNotMatch(publish, /secrets\.|NPM_TOKEN|NODE_AUTH_TOKEN/);
});

it("T050 pins every action to a commit and runs the Node version the plugin needs", () => {
	const workflows = ci + publish;
	const actions = [...workflows.matchAll(/uses: (\S+)/g)].map(([, action]) => action ?? "");
	assert.equal(actions.length, 7);
	for (const action of actions) assert.match(action, /^actions\/[a-z-]+@[a-f0-9]{40}$/);
	const versions = [...workflows.matchAll(/node-version: '(.+)'/g)].map(([, version]) => version);
	assert.deepEqual(versions, ["26.15.1", "26.15.1", "26.15.1"]);
	assert.equal(manifest.engines.node, ">=26.15.1");
});

/** What has no place in a public package, and how it looks. */
const PRIVATE = {
	"an e-mail address": /[\w.+-]+@[\w-]+\.[a-z]{2,}(?![\w/])/i,
	"a home folder": /\/(?:home|Users)\/\w|[A-Z]:\\Users\\/,
	"a private host":
		/\b(?:10\.\d{1,3}|127\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}\b|\/\/[\w.-]+\.(?:internal|corp|local)\b/,
	"a chat address": /\b\d{17,20}\b/,
	"a token":
		/\b(?:gh[pousr]_|github_pat_|npm_|sk-|xox[abprs]-|AKIA|AIza|glpat-)[\w-]{12,}|\beyJ[\w-]{10,}\.[\w-]{10,}/,
	"a private key": /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
	"a word for internal use": /\b(?:confidential|internal use only|do not distribute)\b|社外秘|社内秘|部外秘/i,
};
/** Whose names may stand in an address or a package's scope: the plugin's own, and what it is built on. */
const HOSTS = ["github.com", "pi.dev", "registry.npmjs.org", "www.npmjs.com", "example.com"];
const OWNERS = ["earendil-works", "MINTY1st"];
const SCOPES = ["@earendil-works", "@minty1st", "@biomejs", "@testing-library", "@types"];

/** What `text` has that isn't for the public. */
function findings(text: string): string[] {
	const found = Object.entries(PRIVATE).flatMap(([what, look]) => {
		const [match] = look.exec(text) ?? [];
		return match === undefined ? [] : [`${what}: ${match}`];
	});
	const hosts = [...text.matchAll(/https?:\/\/([\w.-]+\.\w+)/g)].map(([, host]) => host ?? "");
	const owners = [...text.matchAll(/github\.com\/([\w-]+)/g)].map(([, name]) => name ?? "");
	const scopes = [...text.matchAll(/["'`:]?(@[a-z][\w-]*)\/[a-z]/g)].map(([, scope]) => scope ?? "");
	return [
		...found,
		...hosts.filter((host) => !HOSTS.includes(host)),
		...owners.filter((name) => !OWNERS.includes(name)),
		...scopes.filter((scope) => !SCOPES.includes(scope)),
	];
}

it("T051 publishes no personal data, other company's name, internal word or token", () => {
	const seen = [
		`ann${"@"}mail.test`,
		`/${"home"}/ann/notes`,
		`ghp_${"a".repeat(36)}`,
		"https://wiki.acme.test/plan",
		"https://github.com/acme/plan",
		"Confidential",
		"192.168.0.7",
		"http://build.local/",
	];
	for (const example of seen) assert.notDeepEqual(findings(example), [], example);
	const published = packed().map((name) => [name, findings(read(name))]);
	assert.deepEqual(
		published.filter(([, found]) => found?.length !== 0),
		[],
	);
	const workflows = [...readdirSync(`${ROOT}.github/workflows`).map((name) => `.github/workflows/${name}`)];
	for (const name of workflows) assert.deepEqual(findings(read(name)), [], name);
	assert.match(read("README.md"), /^# Work Hub\n/);
});

it("T069 the README's screenshots are PNG files in the repository, and none of docs/ is packed", () => {
	const shots = [...read("README.md").matchAll(/!\[[^\]]+\]\((docs\/screenshots\/[\w-]+\.png)\)/g)].map(
		([, path]) => path ?? "",
	);
	assert.deepEqual(
		shots.toSorted(),
		["board", "drawer", "gates"].map((name) => `docs/screenshots/${name}.png`),
	);
	for (const path of shots) {
		assert.equal(existsSync(`${ROOT}${path}`), true, path);
		assert.equal(readFileSync(`${ROOT}${path}`).subarray(0, 8).toString("hex"), "89504e470d0a1a0a", path);
	}
	assert.deepEqual(
		packed().filter((path) => path.startsWith("docs/")),
		[],
	);
});

it("T070 speaks of briefs and pipelines to everyone, in every published file, with a stable version", () => {
	const published = packed();
	for (const name of ["src/i18n/messages-ja.ts", "src/server/sample-project.ts"])
		assert.ok(published.includes(name), name);
	for (const name of published) assert.doesNotMatch(read(name), /\bduet\b/i, name);
	for (const name of ["README.md", "CHANGELOG.md", "plugin.json"]) {
		assert.match(read(name), /brief/i, name);
		assert.doesNotMatch(read(name), /devflow (?:run|gate|progress|pipeline)|gates of a devflow/i, name);
	}
	assert.match(manifest.description, /brief/i);
	assert.match(manifest.version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
});

it("T091 the README and the changelog tell of the status command, who may run it, and that no way leads back", () => {
	const [, security = ""] = read("README.md").split("\n## Privacy and security\n");
	assert.match(security.split("\n## ")[0] ?? "", /`work-hub-status`/);
	assert.match(read("README.md"), /\n## Status command\n[^#]*`server\.sock`/);
	assert.match(read("README.md"), /0\.1\.1 can't open/);
	const [, release = ""] = read("CHANGELOG.md").split("\n## [0.2.0]");
	const notes = release.split("\n## [")[0] ?? "";
	for (const said of ["`briefId`", "`work-hub-status`", "2,000", "0.1.1"]) assert.ok(notes.includes(said), said);
});

const ENTRIES = ["contract.server.ts", "contract.ts", "own.ts", "plugin.ts", "server.ts", "web.tsx", "worker.ts"];
const LAYERS = ["domain", "i18n", "server", "web", "worker"];
const SOURCE = /\.(?:tsx?|css)$/;

it("T071 keeps every source under src/: its seven entries, a folder per layer, and none at the root", () => {
	const root = readdirSync(ROOT).filter((name) => !name.startsWith(".") && name !== "node_modules");
	assert.deepEqual(
		root.filter((name) => SOURCE.test(name)),
		[],
	);
	const settings = ["biome.json", "package-lock.json", "package.json", "tsconfig.json"];
	const folders = ["docs", "scripts", "src", "test"];
	assert.deepEqual(root.toSorted(), [...PUBLISHED_BESIDE, ...settings, ...folders].toSorted());
	assert.deepEqual(readdirSync(`${ROOT}src`).toSorted(), [...ENTRIES, ...LAYERS].toSorted());
	const sources = filesUnder("src");
	assert.deepEqual(
		ENTRIES.filter((name) => !sources.includes(`src/${name}`)),
		[],
	);
	assert.deepEqual(
		sources.filter((path) => !SOURCE.test(path) || path.includes(".test.")),
		[],
	);
});

it("T072 other plugins import the contract at the same name, and the package is src/ and five files", async () => {
	assert.deepEqual(manifest.exports, EXPORTS);
	assert.equal(import.meta.resolve(`${manifest.name}/contract`), new URL("../src/contract.ts", import.meta.url).href);
	const contract = await import("../src/contract.ts");
	assert.equal(contract.WorkHubApp, "minty.work-hub.app");
	assert.equal(contract.WorkHubToolsKind.name, "minty.work-hub.tools");
	assert.equal(contract.WORK_HUB_SWITCHES.length, 6);
	assert.deepEqual(manifest.files, ["src", ...PUBLISHED_BESIDE]);
	const published = packed();
	assert.equal(published.filter((path) => path.startsWith("src/")).length, 59);
	assert.deepEqual(published.toSorted(), everythingPublished());
	assert.deepEqual(
		published.filter((path) => /^(?:docs|test|scripts|\.github)\//.test(path)),
		[],
	);
});

it("T138 server plugins import the registry of execution providers, of types and one name", async () => {
	const url = new URL("../src/contract.server.ts", import.meta.url).href;
	assert.equal(import.meta.resolve(`${manifest.name}/contract/server`), url);
	const contract = await import("../src/contract.server.ts");
	assert.deepEqual(Object.keys(contract), ["WorkHubExecutionProviders"]);
	assert.equal(contract.WorkHubExecutionProviders.name, "minty.work-hub.execution-providers");
});

it("T138 the README names every setting and the providers' contract, and no view that is gone", () => {
	const readme = read("README.md");
	const sources = filesUnder("src").map(read).join("\n");
	const settings = new Set(sources.match(/PI_ROAM_WORK_HUB_[A-Z_]+/g));
	assert.equal(settings.size, 3);
	for (const setting of settings) assert.ok(readme.includes(`\`${setting}\``), setting);
	assert.ok(readme.includes(`${manifest.name}/contract/server`));
	assert.doesNotMatch(readme, /\bOverview\b|\btimeline\b|nothing to configure|makes no requests/i);
});

it("T156 the README tells of the hub beside the chat, Pi Roam's inbox and the column that follows a run", () => {
	assert.equal(manifest.version, "0.5.0");
	const [, has = ""] = read("README.md").split("\n## What it has\n");
	const [features = ""] = has.split("\n## ");
	assert.match(features, /\n- \*\*Beside the chat\.\*\* [^\n]*Add a view/);
	assert.match(features, /\n- \*\*In Pi Roam's inbox\.\*\* [^\n]*Open in Work Hub/);
	assert.match(features, /\n- \*\*Tasks that follow their pipeline\.\*\* [^\n]*In progress[^\n]*Review/);
});

it("T073 checks the types of src/ and test/, and Pi Roam's plugin check finds nothing new", () => {
	assert.deepEqual(JSON.parse(read("tsconfig.json")), {
		extends: "@earendil-works/pi-roam/tsconfig.plugin.json",
		include: ["src/**/*", "test/**/*"],
	});
	const command = join(ROOT, "node_modules/@earendil-works/pi-roam/dist/pi-roam.js");
	const answer = execFileSync(process.execPath, [command, "plugin", "check", ".", "--json"], {
		cwd: ROOT,
		encoding: "utf8",
	});
	const found: { level: string; path: string; text: string }[] = JSON.parse(answer);
	assert.deepEqual(
		found.map(({ level, path }) => [level, path]),
		[["warning", "plugin.json"]],
	);
	assert.match(found[0]?.text ?? "", /^work-hub reads work_hub in a kind's tool names/);
});

const HOST = "@earendil-works/pi-roam/v1/";
/** Which layers a layer may import, and whose side of Pi Roam: a facet is built for its own side alone. */
const MAY_IMPORT: Readonly<Record<string, readonly string[]>> = {
	shared: ["shared"],
	domain: ["shared", "domain"],
	i18n: ["shared", "i18n", "type web"],
	server: ["shared", "domain", "server", `${HOST}server`],
	worker: ["shared", "domain", "worker", `${HOST}worker`],
	web: ["shared", "domain", "i18n", "web", `${HOST}web`],
};

/** A source's layer: its folder, or the facet that an entry starts; `shared` is what every facet may name. */
function layerOf(path: string): string {
	const [, layer = ""] = /^src\/([\w-]+)/.exec(path) ?? [];
	return LAYERS.includes(layer) ? layer : "shared";
}

/** What the source at `path` imports against `MAY_IMPORT`. */
function trespasses(path: string, text: string): string[] {
	const imports = text.matchAll(/^(?:import|export)\b( type\b)?[^"';]*"([^"]+)"|\bimport\("([^"]+)"\)/gm);
	return [...imports].flatMap(([, type, named, dynamic]) => {
		const target = named ?? dynamic ?? "";
		const side = /^@earendil-works\/pi-roam\/v1\/(?:server|web|worker)(?=\/|$)/.exec(target)?.[0];
		if (side === undefined && !target.startsWith(".")) return [];
		const layer = side ?? layerOf(posix.join(posix.dirname(path), target));
		const allowed = MAY_IMPORT[layerOf(path)] ?? [];
		const isAllowed = allowed.includes(layer) || (type !== undefined && allowed.includes(`type ${layer}`));
		return isAllowed ? [] : [`${path}: ${target}`];
	});
}

it("T074 no layer imports what is not its own to: the rules nothing else, and no facet another's", () => {
	const wrong = [
		["src/domain/domain.ts", 'import { serveStore } from "../server/store.ts";'],
		["src/domain/domain.ts", 'import type {\n\tRouteShape,\n} from "@earendil-works/pi-roam/v1/web";'],
		["src/server.ts", 'import "./web/hub-kit.tsx";'],
		["src/server/store.ts", 'export * from "../worker/agent-tools.ts";'],
		["src/worker/agent-tools.ts", 'const store = await import("../server/store.ts");'],
		["src/web.tsx", 'import { admitOwner } from "@earendil-works/pi-roam/v1/server/control";'],
		["src/i18n/messages.ts", 'import { workHubRoute } from "../web/work-hub-route.ts";'],
	] as const;
	for (const [path, text] of wrong) assert.equal(trespasses(path, text).length, 1, `${path}: ${text}`);
	const sources = filesUnder("src").filter((path) => /\.tsx?$/.test(path));
	assert.equal(sources.length, 57);
	assert.deepEqual(
		sources.flatMap((path) => trespasses(path, read(path))),
		[],
	);
});

it("T113 the hub's styles name no color of their own, only the design system's", () => {
	const styles = read("src/web/work-hub.module.css");
	const own = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/gi;
	assert.deepEqual(styles.match(own) ?? [], []);
	const colors = [...styles.matchAll(/(?:^|[\s-])(?:color|background):\s*([^;]+);/g)].map(([, value]) => value);
	assert.ok(colors.length > 0);
	assert.deepEqual(
		colors.filter((value) => !/^(?:var\(--|none$|inherit$|transparent$)/.test(value ?? "")),
		[],
	);
});

const paletteSheet = "src/web/appearance.module.css";
const skinSheet = read(paletteSheet);

function luminance(hex: string) {
	const linear = (start: number) => {
		const channel = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
		return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * linear(0) + 0.7152 * linear(2) + 0.0722 * linear(4);
}

it("T170 the palette meets text and input contrast in both schemes", () => {
	const palette = new Map(
		[...skinSheet.matchAll(/--wh-([\w-]+):\s*light-dark\(#([\da-f]{6}),\s*#([\da-f]{6})\)/gi)].map(
			([, name, light, dark]) => [name, [light, dark]],
		),
	);
	function contrasts(foregrounds: string[], backgrounds: string[], minimum = 4.5) {
		for (const index of [0, 1])
			for (const foreground of foregrounds)
				for (const background of backgrounds) {
					const text = palette.get(foreground)?.[index];
					const surface = palette.get(background)?.[index];
					assert.ok(text && surface, `${foreground} on ${background}`);
					const first = luminance(text) + 0.05;
					const second = luminance(surface) + 0.05;
					const ratio = Math.max(first, second) / Math.min(first, second);
					assert.ok(ratio >= minimum, `${foreground} #${text} on ${background} #${surface}: ${ratio}`);
				}
	}
	const surfaces = ["card", "raised", "canvas"];
	contrasts(["text", "secondary", "muted", "link"], [...surfaces, "shell"]);
	contrasts(["on-action"], ["action", "action-hover", "action-active"]);
	contrasts(["positive", "warning", "negative"], surfaces);
	contrasts(["line-input"], ["raised", "canvas"], 3);
});

it("T169 release 0.5.0 adds just the appearance module and stylesheet to the published sources", () => {
	const lock = JSON.parse(read("package-lock.json"));
	assert.deepEqual(
		[manifest.version, lock.version, lock.packages[""].version, JSON.parse(read("plugin.json")).version],
		Array(4).fill("0.5.0"),
	);
	assert.match(read("CHANGELOG.md"), /^## \[0\.5\.0\]/m);
	const sources = filesUnder("src");
	assert.deepEqual(sources.filter((path) => path.includes("/appearance.")).sort(), [
		paletteSheet,
		"src/web/appearance.tsx",
	]);
	assert.deepEqual([sources.length, sources.filter((path) => /\.tsx?$/.test(path)).length], [59, 57]);
});

it("T174 only AnswerFoot is replaced, without a testing back door", () => {
	const entry = read("src/web.tsx");
	assert.match(
		entry,
		/self\.contribute\(Components,\s*\[componentOf\(AnswerFoot, SkinAnswerFoot, \{ replaces: true \}\)\]\)/,
	);
	const published = filesUnder("src").map(read).join("\n");
	assert.equal(published.match(/\bcomponentOf\s*\(/g)?.length, 1);
	assert.doesNotMatch(published, /\btest-|\bprobe\b/i);
});

const hubSheet = read("src/web/work-hub.module.css");
const stripComments = (styles: string) => styles.replaceAll(/\/\*[\s\S]*?\*\//g, "");
const rawColor = /#[a-f\d]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|device-cmyk)\(/i;
const support = "@supports (color: light-dark(#000, #fff))";

function colorViolations(styles: string, palette: boolean) {
	const source = stripComments(styles).replace(support, "");
	const declarations = [...source.matchAll(/(?:^|[\s{;])([\w-]+)\s*:\s*([^;{}]+);/g)];
	return declarations.flatMap(([line, name = "", value = ""]) => {
		if (palette && name.startsWith("--wh-")) return [];
		if (rawColor.test(value)) return [line];
		if (
			!/(?:^|-)(?:color|background|fill|stroke|box-shadow|outline|border(?:-(?:block|inline)(?:-start|-end)?)?)$/.test(
				name,
			)
		)
			return [];
		const words = value.replaceAll(
			/var\(--[\w-]+\)|-?[\d.]+(?:px|rem)?|\b(?:inset|solid|dashed|dotted|inherit|none|transparent|currentColor)\b|[\s,]/g,
			"",
		);
		return words === "" ? [] : [line];
	});
}

it("T171 only --wh- declarations in the palette may name colors", () => {
	assert.equal(colorViolations(".card { color: crimson; background: rgb(0 0 0); }", true).length, 2);
	assert.equal(colorViolations(".card { --wh-ink: #aabbcc; }", false).length, 1);
	for (const file of filesUnder("src").filter((file) => file.endsWith(".css")))
		assert.deepEqual(colorViolations(read(file), file === paletteSheet), [], file);
});

/** Split selector lists, but not an :is() or :not() argument list. */
function selectors(styles: string) {
	return [...stripComments(styles).matchAll(/([^{}]+)\{/g)].flatMap(([, head = ""]) => {
		const rule = head.trim();
		if (/^@(?:media|supports|keyframes)\b|^(?:from|to)$/.test(rule)) return [];
		return rule.replaceAll(/\([^()]*\)/g, "()").split(/\s*,\s*/);
	});
}

it("T172 the whole shell stylesheet is feature gated and reaches only scoped elements", () => {
	const source = stripComments(skinSheet).trim();
	assert.ok(source.startsWith(`${support} {`));
	let depth = 0;
	for (const part of source.matchAll(/[{}]/g)) {
		depth += part[0] === "{" ? 1 : -1;
		if (depth === 0) assert.equal(part.index, source.length - 1);
	}
	assert.equal(depth, 0);
	assert.doesNotMatch(source, /!\s*important|chord_|-module_|url\s*\(|@import/i);
	const rules = selectors(source);
	assert.ok(rules.length > 20);
	for (const rule of rules) assert.match(rule, /^(?::root\.full\b|\[data-hub-skin\]|\.answer(?:Foot|Actions)\b)/);
});

it("T173 the stock 0.4.0 styles are byte-for-byte intact and only the switch and hidden mark are unscoped", () => {
	const [standard = "", skin = ""] = hubSheet.split("\n/* The skin */");
	assert.equal(standard.split("\n").length, 751);
	assert.equal(
		createHash("sha256").update(standard).digest("hex"),
		"6e0a642b97b3333587669173fe001d2d47878cedc6a668e4a9ab392d5db5a91e",
	);
	const rules = selectors(skin);
	assert.ok(rules.length > 20);
	for (const rule of rules) assert.match(rule, /^(?:(?:\.\w+)?\[data-hub-skin\]|\.appearance\w*\b|\.columnMark\b)/);
});

it("T192 owners can find the default, how to restore standard styling and the two limits", () => {
	const readme = read("README.md");
	const section = (name: string) => readme.split(`\n## ${name}\n`)[1]?.split("\n## ")[0] ?? "";
	const description = section("What it has")
		.split("\n")
		.find((line) => line.startsWith("- **Appearance.** "));
	assert.ok(description, "An owner needs to know the new default before installing");
	for (const phrase of [
		"All of Pi Roam",
		"default",
		"Work Hub only",
		"Standard",
		"navigation",
		"Work Hub: Switch appearance",
		"device",
	])
		assert.ok(description.includes(phrase), phrase);
	const limitations = section("Limitations");
	assert.match(limitations, /Work Hub only[^\n]*menus[^\n]*standard/);
	assert.match(limitations, /AnswerFoot[^\n]*replacement/);
});
