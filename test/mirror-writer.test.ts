// The mirror on a disk: where it writes, how, and what it never touches.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { assertSafeMirrorRelativePath, syncMirrorDirectory } from "../src/server/mirror-writer.ts";

let root: string;
beforeEach(async () => {
	root = await mkdtemp(join(tmpdir(), "work-hub-mirror-"));
});
afterEach(() => rm(root, { recursive: true, force: true }));

const mirror = (...parts: string[]) => join(root, ".pi-roam", "work-hub", ...parts);
const bundle = (...slugs: string[]) =>
	new Map([
		[".gitignore", "*\n"],
		["INDEX.md", `${slugs.join()}\n`],
		...slugs.map((slug) => [`projects/${slug}/README.md`, `# ${slug}\n`] as const),
	]);

it("T128 writes nothing without a root", async () => {
	for (const none of [undefined, "", " "]) await syncMirrorDirectory(none, bundle("search"));
	assert.deepEqual(await readdir(root), []);
});

it("T128 writes the files for their owner alone, leaves no other behind, and rewrites only what changed", async () => {
	await syncMirrorDirectory(root, bundle("search"));
	assert.deepEqual(await readdir(root), [".pi-roam"]);
	assert.deepEqual((await readdir(mirror())).sort(), [".gitignore", "INDEX.md", "projects"]);
	assert.equal(await readFile(mirror("projects", "search", "README.md"), "utf8"), "# search\n");
	const before = await stat(mirror("INDEX.md"));
	assert.equal(before.mode & 0o777, 0o600);
	await syncMirrorDirectory(root, bundle("search"));
	assert.equal((await stat(mirror("INDEX.md"))).ino, before.ino);
	await syncMirrorDirectory(root, bundle("search", "login"));
	assert.equal(await readFile(mirror("INDEX.md"), "utf8"), "search,login\n");
	assert.notEqual((await stat(mirror("INDEX.md"))).ino, before.ino, "replaced as a whole");
});

it("T128 removes the folders of removed projects, and nothing else", async () => {
	await syncMirrorDirectory(root, bundle("search", "login"));
	await writeFile(mirror("projects", "note.txt"), "mine");
	const other = join(root, "other");
	await mkdir(other);
	await writeFile(join(other, "kept"), "kept");
	await symlink(other, mirror("projects", "link"));
	await syncMirrorDirectory(root, bundle("login"));
	assert.deepEqual((await readdir(mirror("projects"))).sort(), ["link", "login", "note.txt"]);
	assert.deepEqual(await readdir(other), ["kept"]);
});

it("T128 refuses a path out of its folder", async () => {
	for (const path of ["", "/etc/x", "../x", "a/../../x", "a//b", "./x", "a\\b", "a\0b", "C:x"]) {
		assert.throws(() => assertSafeMirrorRelativePath(path), /no path of the mirror/, path);
		await assert.rejects(syncMirrorDirectory(root, new Map([[path, "x"]])));
	}
	assert.deepEqual(await readdir(root), [], "refused before anything was written");
	await assert.rejects(syncMirrorDirectory("/", bundle()), /top of a disk/);
});

it("T128 follows no symbolic link on the way", async () => {
	const outside = join(root, "outside");
	const home = join(root, "home");
	for (const folder of [outside, home]) await mkdir(folder);
	await symlink(outside, join(home, ".pi-roam"));
	await assert.rejects(syncMirrorDirectory(home, bundle("search")), /no real folder/);
	await syncMirrorDirectory(root, bundle("search"));
	await rm(mirror("projects", "search"), { recursive: true });
	await symlink(outside, mirror("projects", "search"));
	await assert.rejects(syncMirrorDirectory(root, bundle("search")), /no real folder/);
	await rm(mirror("INDEX.md"));
	await writeFile(join(outside, "target"), "kept");
	await symlink(join(outside, "target"), mirror("INDEX.md"));
	await rm(mirror("projects", "search"));
	await syncMirrorDirectory(root, bundle("search"));
	assert.equal(await readFile(join(outside, "target"), "utf8"), "kept", "the link is replaced, not written through");
});
