// Writes the Markdown mirror (`mirror-markdown.ts`) into `<root>/.pi-roam/work-hub/`, and nothing anywhere else: no
// path of a bundle leaves that folder, and no symbolic link is followed on the way into it.

import { randomUUID } from "node:crypto";
import { lstat, mkdir, readdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";

const FOLDER = [".pi-roam", "work-hub"] as const;

/** Refuses a path that isn't a plain one with `/` between its folders. */
export function assertSafeMirrorRelativePath(path: string): void {
	const isPlain = path !== "" && !path.includes("\\") && !path.includes("\0") && !path.includes(":");
	const isInside = path.split("/").every((part) => part !== "" && part !== "." && part !== "..");
	if (!isPlain || !isInside) throw new Error(`work-hub: no path of the mirror: ${JSON.stringify(path)}`);
}

const isMissing = (error: unknown): boolean => (error as { readonly code?: unknown } | null)?.code === "ENOENT";

/** What is at `path` itself, a link not followed; undefined when nothing is. */
async function at(path: string) {
	try {
		return await lstat(path);
	} catch (error) {
		if (isMissing(error)) return undefined;
		throw error;
	}
}

/** Makes `parts` below `base` one by one, each a real folder. */
async function realFolder(base: string, parts: readonly string[]): Promise<string> {
	let folder = base;
	for (const part of parts) {
		folder = join(folder, part);
		if ((await at(folder)) === undefined) await mkdir(folder, { mode: 0o700 });
		if (!(await lstat(folder)).isDirectory()) throw new Error("work-hub: the mirror's folder is no real folder");
	}
	return folder;
}

async function writeWhole(mirror: string, path: string, text: string): Promise<void> {
	const target = resolve(mirror, path);
	if (!target.startsWith(mirror + sep)) throw new Error("work-hub: a file outside of the mirror");
	const folder = await realFolder(mirror, path.split("/").slice(0, -1));
	const there = await at(target);
	if (there?.isFile() && (await readFile(target, "utf8")) === text) return;
	const temporary = join(folder, `.tmp-${randomUUID()}`);
	try {
		await writeFile(temporary, text, { mode: 0o600, flag: "wx" });
		await rename(temporary, target);
	} catch (error) {
		await rm(temporary, { force: true });
		throw error;
	}
}

/** Removes the folders of projects that are no more. A link or a file there is not the mirror's, and stays. */
async function removeGone(mirror: string, paths: Iterable<string>): Promise<void> {
	const kept = new Set([...paths].map((path) => path.split("/")).map(([top, slug]) => `${top}/${slug}`));
	const projects = join(mirror, "projects");
	if (!(await at(projects))?.isDirectory()) return;
	for (const entry of await readdir(projects, { withFileTypes: true }))
		if (entry.isDirectory() && !kept.has(`projects/${entry.name}`))
			await rm(join(projects, entry.name), { recursive: true, force: true });
}

/** Brings the mirror below `root` to `bundle`; without a root it touches nothing. */
export async function syncMirrorDirectory(
	root: string | undefined,
	bundle: ReadonlyMap<string, string>,
): Promise<void> {
	if (root === undefined || root.trim() === "") return;
	for (const path of bundle.keys()) assertSafeMirrorRelativePath(path);
	const realRoot = await realpath(root);
	if (dirname(realRoot) === realRoot) throw new Error("work-hub: the mirror's root can't be the top of a disk");
	if (!(await lstat(realRoot)).isDirectory()) throw new Error("work-hub: the mirror's root is no folder");
	const mirror = await realFolder(realRoot, FOLDER);
	for (const [path, text] of bundle) await writeWhole(mirror, path, text);
	await removeGone(mirror, bundle.keys());
}
