// The hub as Markdown files that anyone may read: which files, under which names, and what never gets into them.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { ProjectId } from "../src/contract.ts";
import { firstStages } from "../src/domain/devflow-logic.ts";
import { redactSecrets, renderMirrorBundle, safeProjectSlug } from "../src/domain/mirror-markdown.ts";
import type { Adr } from "../src/own.ts";
import { aHub, aProject, aRun, aTask, PROJECT, task } from "./hub-data.ts";

const adr = (title: string, status: Adr["status"], more: Partial<Adr> = {}): Adr => ({
	adrId: title,
	title,
	status,
	context: "",
	decision: `${title} it is`,
	rationale: "",
	alternatives: "",
	updatedAtMs: Date.UTC(2026, 11, 2),
	...more,
});

const text = (files: ReadonlyMap<string, string>, path: string): string => {
	const found = files.get(path);
	assert.ok(found !== undefined, `${path} is one of ${[...files.keys()].join(", ")}`);
	return found;
};

it("T117 an empty hub is an index that says so, and a rule that keeps the mirror out of Git", () => {
	const files = renderMirrorBundle(aHub());
	assert.deepEqual([...files.keys()], [".gitignore", "INDEX.md"]);
	assert.equal(
		text(files, ".gitignore"),
		"# Auto-generated read-only mirror of Pi Roam Work Hub. Do not commit.\n*\n",
	);
	const index = text(files, "INDEX.md");
	assert.ok(index.startsWith("<!-- Auto-generated read-only mirror by Pi Roam Work Hub. Do not edit manually. -->\n"));
	assert.match(index, /- Active projects: 0\n- Tasks in progress: 0\n- Waiting for approval: 0\n/);
	assert.match(index, /No projects/);
});

it("T117 each project is four files, and the index links to them with what is open", () => {
	const project = aProject({
		briefId: "brief-1",
		specs: [{ specId: "s", title: "Under 50 ms", detail: "Measured\n\n# at the edge" }],
		adrs: [adr("SQLite", "accepted"), adr("Redis", "superseded"), adr("Cache", "proposed")],
	});
	const run = aRun({
		taskId: task("two"),
		managed: true,
		executionState: "awaiting_approval",
		gateStatus: "awaiting_approval",
		prUrl: "https://github.com/example/search/pull/7",
	});
	const files = renderMirrorBundle(
		aHub({
			projects: [project],
			tasks: [
				aTask("one", { column: "done" }),
				aTask("two", { column: "in_progress", priority: "high", dueDate: "2026-12-24", tags: ["ui", "a|b"] }),
			],
			devflows: [run],
		}),
	);
	const folder = "projects/brief-1";
	assert.deepEqual(
		[...files.keys()].slice(2),
		["README", "specs", "adrs", "tasks"].map((name) => `${folder}/${name}.md`),
	);
	const index = text(files, "INDEX.md");
	assert.match(index, /\[Search revamp\]\(projects\/brief-1\/README\.md\)/);
	assert.match(index, /active, brief `brief-1`, 1 spec, 3 decision records, 1 open task\n/);
	assert.match(
		index,
		/## Pipelines that need the owner\n\n- Index rebuild \(Search revamp\): awaiting_approval at design/,
	);

	const readme = text(files, `${folder}/README.md`);
	for (const said of ["# Search revamp", "Faster search", "People wait too long.", "(specs.md)", "(tasks.md)"])
		assert.ok(readme.includes(said), said);
	assert.match(text(files, `${folder}/specs.md`), /## Under 50 ms\n\n> Measured\n>\n> # at the edge\n/);

	const adrs = text(files, `${folder}/adrs.md`);
	const [current = "", history = ""] = adrs.split("\n## History\n");
	assert.ok(current.includes("### SQLite") && current.includes("### Cache") && !current.includes("Redis"));
	assert.ok(history.includes("### Redis") && history.includes("superseded"));

	const tasks = text(files, `${folder}/tasks.md`);
	assert.deepEqual(
		[...tasks.matchAll(/^## (.+)$/gm)].map(([, column]) => column),
		["backlog", "in_progress", "review", "done"],
	);
	assert.match(tasks, /- \*\*brief-1 \\#2\*\* Task two \(high, due 2026-12-24\) #ui #a\\?\|b/);
	assert.match(tasks, /awaiting_approval.*https:\/\/github\.com\/example\/search\/pull\/7/);
	assert.ok([...files.values()].slice(1).every((file) => file.startsWith("<!-- Auto-generated")));
});

it("T117 a folder's name is safe whatever the ID is, and no two projects share one", () => {
	const slug = (briefId: string | null, used: string[] = [], projectId = "0192f0c1-7a2b") =>
		safeProjectSlug({ briefId, projectId: projectId as ProjectId }, new Set(used));
	assert.equal(slug("brief-1.a_b"), "brief-1.a_b");
	assert.equal(slug(null), "0192f0c1-7a2b");
	for (const bad of [
		"..",
		".",
		"../../etc/passwd",
		"/etc",
		"a/b",
		"a\\b",
		"-rf",
		".hidden",
		"案件",
		"a\0b",
		"a..b",
		"",
	]) {
		const safe = slug(bad);
		assert.match(safe, /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, JSON.stringify(bad));
		assert.ok(!safe.includes(".."), safe);
	}
	assert.equal(slug("x".repeat(200)).length, 64);
	assert.equal(slug("brief-1", ["brief-1"]), "brief-1-0192f0c1");
	assert.equal(slug("Brief-1", ["brief-1"]), "Brief-1-0192f0c1", "some file systems fold case");
	const long = slug("x".repeat(64), ["x".repeat(64)]);
	assert.ok(long.length <= 64 && long.endsWith("-0192f0c1"), long);

	const same = ["0192f0c1-a", "0192f0c1-b", "0192f0c1-c"].map((id) =>
		aProject({ projectId: id as ProjectId, briefId: "same" }),
	);
	const files = renderMirrorBundle(aHub({ projects: same }));
	assert.equal(files.size, 2 + 3 * 4);
});

const filler = (length: number) => "a1B2".repeat(20).slice(0, length);
// Put together here, so that no text of this file looks like a token itself.
const SECRETS = [
	`ghp_${filler(36)}`,
	`gho_${filler(36)}`,
	`github_pat_${filler(40)}`,
	`npm_${filler(36)}`,
	`sk-${filler(40)}`,
	`xoxb-${filler(24)}`,
	`AKIA${"ABCD".repeat(4)}`,
	`AIza${filler(35)}`,
	`glpat-${filler(20)}`,
	`eyJ${filler(20)}.${filler(24)}.${filler(24)}`,
	`Bearer ${filler(32)}==`,
	`-----BEGIN RSA ${"PRIVATE"} KEY-----\n${filler(64)}\n-----END RSA ${"PRIVATE"} KEY-----`,
];

it("T118 a secret is masked wherever it stands, and other words are kept", () => {
	for (const secret of SECRETS) {
		const masked = redactSecrets(`before ${secret} after`);
		assert.ok(!masked.includes(filler(12)) && !masked.includes("ABCDABCD"), masked);
		assert.match(masked, /^before .*\[REDACTED\] after$/);
	}
	const cut = `-----BEGIN ${"PRIVATE"} KEY-----\n${filler(64)}`;
	assert.equal(redactSecrets(cut), "[REDACTED]", "a key whose end was cut off");
	const plain =
		"The task-management-dashboard-list sk-1 asks a bearer of news; npm_config is set. 判断ログ。 eyJ. AKIA";
	assert.equal(redactSecrets(plain), plain);
});

it("T118 no text of the hub brings a secret into the mirror", () => {
	const [secret = ""] = SECRETS;
	const said = `Use ${secret} here`;
	const stages = firstStages("two_stage").map((stage) => ({ ...stage, summary: said }));
	const files = renderMirrorBundle(
		aHub({
			projects: [
				aProject({
					title: said,
					summary: said,
					background: said,
					briefId: secret,
					specs: [{ specId: "s", title: said, detail: said }],
					adrs: [adr(said, "accepted", { context: said, decision: said, rationale: said, alternatives: said })],
				}),
			],
			tasks: [aTask("one", { title: said, description: said, tags: [secret] })],
			devflows: [
				aRun({ title: said, projectId: PROJECT, taskId: task("one"), gateStatus: "awaiting_approval", stages }),
			],
		}),
	);
	for (const [path, file] of files) assert.ok(!path.includes(filler(12)) && !file.includes(filler(12)), path);
	assert.ok(text(files, "INDEX.md").includes("Use [REDACTED] here"));
});
