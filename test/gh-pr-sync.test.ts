// The host's `gh`: what it is called with, and that each way it can fail comes to a snapshot that says so.

import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { type GhExec, isSyncable, syncPr } from "../src/server/gh-pr-sync.ts";

const PR = "https://github.com/octo/hub/pull/7";
const ANSWER = JSON.stringify({
	state: "OPEN",
	isDraft: false,
	mergeable: "MERGEABLE",
	headRefOid: "abc",
	statusCheckRollup: [],
});
const failing =
	(error: object): GhExec =>
	async () => {
		throw Object.assign(new Error("Command failed"), error);
	};
const statusOf = async (exec: GhExec, environment = {}) => {
	const { status, message } = await syncPr(PR, { exec, environment });
	return [status, message];
};

it("T129 asks gh for the address written anew, as one argument of its own", async () => {
	const calls: (readonly string[])[] = [];
	const exec: GhExec = async (args) => {
		calls.push(args);
		return { stdout: ANSWER, stderr: "" };
	};
	const synced = await syncPr(`${PR}/`, { exec, environment: {} });
	assert.deepEqual([synced.status, synced.prState, synced.ciStatus], ["synced", "open", "none"]);
	assert.deepEqual(calls[0]?.slice(0, 4), ["pr", "view", PR, "--json"]);
	for (const url of ["https://example.com/octo/hub/pull/7", `${PR}; id`, "--help"])
		assert.equal((await syncPr(url, { exec, environment: {} })).status, "error", url);
	assert.equal(calls.length, 1, "no other address reaches gh");
});

it("T129 says why there is no answer", async () => {
	assert.deepEqual(await statusOf(failing({ code: "ENOENT" })), ["unavailable", "gh CLI unavailable"]);
	const signedOut = failing({ code: 4, stderr: "To get started, please run:  gh auth login" });
	assert.deepEqual(await statusOf(signedOut), ["unauthenticated", "gh CLI not authenticated"]);
	assert.deepEqual(await statusOf(failing({ killed: true, signal: "SIGTERM" })), ["error", "gh pr view timed out"]);
	const broken: GhExec = async () => ({ stdout: "<html>", stderr: "" });
	assert.deepEqual(await statusOf(broken), ["error", "unexpected answer from gh"]);
	const [status, message = ""] = await statusOf(failing({ stderr: `no\nsuch\nrepo ${"x".repeat(500)}` }));
	assert.equal(status, "error");
	assert.match(message, /^no such repo x+$/);
	assert.equal(message.length, 160);
});

it("T129 leaves gh alone when that is switched off", async () => {
	const exec: GhExec = async () => assert.fail("gh was called");
	for (const setting of ["1", "true"]) {
		const environment = { PI_ROAM_WORK_HUB_DISABLE_GH_SYNC: setting };
		assert.deepEqual(await statusOf(exec, environment), ["unavailable", "gh CLI unavailable"]);
		assert.equal(isSyncable(PR, environment), false);
	}
	assert.equal(isSyncable(PR, {}), true);
	assert.equal(isSyncable("https://example.com/pull/1", {}), false);
});

it("T129 runs the real program with its arguments apart, and without a shell", async () => {
	const folder = await mkdtemp(join(tmpdir(), "work-hub-gh-"));
	const path = process.env.PATH;
	try {
		const program = join(folder, "gh");
		await writeFile(program, `#!/bin/sh\nprintf '%s\\n' "$@" > "${folder}/args"\nprintf '%s' '${ANSWER}'\n`);
		await chmod(program, 0o755);
		process.env.PATH = `${folder}:${path}`;
		assert.equal((await syncPr(PR, { environment: {} })).status, "synced");
		assert.deepEqual((await readFile(join(folder, "args"), "utf8")).split("\n").slice(0, 3), ["pr", "view", PR]);
	} finally {
		process.env.PATH = path;
		await rm(folder, { recursive: true, force: true });
	}
});
