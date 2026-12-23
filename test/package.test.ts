// The published package and the workflows that check and publish it, as their files say.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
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

/** What npm would publish, by path. */
function packed(): string[] {
	const answer = execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
		cwd: ROOT,
		encoding: "utf8",
		stdio: ["ignore", "pipe", "ignore"],
	});
	return JSON.parse(answer)[0].files.map(({ path }: { path: string }) => path);
}

it("T048 has one version everywhere, exports its contract alone, and needs nothing at run time", () => {
	const lock = JSON.parse(read("package-lock.json"));
	const { version } = manifest;
	assert.deepEqual(
		[lock.version, lock.packages[""].version, JSON.parse(read("plugin.json")).version],
		[version, version, version],
	);
	assert.equal(read("CHANGELOG.md").includes(`\n## [${version}]`), true, "the changelog has this version");
	assert.deepEqual(manifest.exports, { "./contract": "./contract.ts" });
	assert.equal(manifest.dependencies, undefined);
});

it("T049 packs every source file, the manifest, the README, the changelog and the license, and nothing else", () => {
	const sources = readdirSync(ROOT).filter((name) => /\.(?:tsx?|css)$/.test(name));
	const expected = [...sources, "plugin.json", "README.md", "CHANGELOG.md", "LICENSE"].toSorted();
	assert.deepEqual(manifest.files.toSorted(), expected);
	assert.deepEqual(packed().toSorted(), [...expected, "package.json"].toSorted());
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
		["board", "diagram", "gates", "overview"].map((name) => `docs/screenshots/${name}.png`),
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

it("T070 speaks of briefs and pipelines to everyone, in every published file, and names 0.1.0", () => {
	const published = packed();
	for (const name of ["messages-ja.ts", "sample-project.ts"]) assert.ok(published.includes(name), name);
	for (const name of published) assert.doesNotMatch(read(name), /\bduet\b/i, name);
	for (const name of ["README.md", "CHANGELOG.md", "plugin.json"]) {
		assert.match(read(name), /brief/i, name);
		assert.doesNotMatch(read(name), /devflow (?:run|gate|progress|pipeline)|gates of a devflow/i, name);
	}
	assert.match(manifest.description, /brief/i);
	assert.equal(manifest.version, "0.1.0");
});
