// The plugin as it is installed: its files without this repository's `node_modules`. A server can't load the repository
// itself, as Pi Roam's own plugins lie inside it there, and plugins never lie inside one another. A test may edit it.

import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const LEFT_OUT = new Set(["node_modules", ".git", "docs", "test"]);

/** Copies the plugin into a new temporary folder, the test's to remove. */
export async function pluginCopy(): Promise<string> {
	const folder = await mkdtemp(join(tmpdir(), "work-hub-plugin-"));
	await cp(ROOT, folder, { recursive: true, filter: (source) => !LEFT_OUT.has(basename(source)) });
	return folder;
}

const PACE = "const EVERY_MS = 15_000;";

/** Makes the copy at `hub` ask its providers often enough for a test to wait for what they say. */
export async function quicken(hub: string): Promise<void> {
	const dispatcher = join(hub, "src/server/execution-dispatcher.ts");
	const source = await readFile(dispatcher, "utf8");
	assert.ok(source.includes(PACE));
	await writeFile(dispatcher, source.replace(PACE, "const EVERY_MS = 50;"));
}

/**
 * A plugin whose provider takes every start, comes to the gate after the design, and is done once that is approved.
 * What it is asked is a line each in its file `calls`; `more` is what it reports of the design
 * besides, which its file `report` keeps.
 * It takes the contract from the hub's copy at `hub`, as an installed one would from the package.
 */
export async function providerPlugin(hub: string, more: object = {}): Promise<string> {
	const folder = await mkdtemp(join(tmpdir(), "work-hub-provider-"));
	await mkdir(join(folder, "src"));
	const manifest = { name: "test.robot", version: "1.0.0", title: "Robot", description: "A provider for tests." };
	await writeFile(join(folder, "plugin.json"), JSON.stringify(manifest));
	await writeFile(join(folder, "package.json"), JSON.stringify({ name: "robot", version: "1.0.0", type: "module" }));
	const source = PROVIDER.replace("CONTRACT", join(hub, "src/contract.server.ts"))
		.replace("CALLS", join(folder, "calls"))
		.replace("REPORT", join(folder, "report"));
	await writeFile(join(folder, "report"), JSON.stringify(more));
	await writeFile(join(folder, "src/server.ts"), source);
	return folder;
}

const PROVIDER = `
import { appendFileSync, readFileSync } from "node:fs";
import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { WorkHubExecutionProviders } from "CONTRACT";

const phases = new Map();
const put = (asked, phase) => async ({ dispatchId }) => {
	appendFileSync("CALLS", asked + "\\n");
	phases.set(dispatchId, phase);
	return { kind: "accepted", externalRunId: dispatchId };
};
const robot = {
	id: "robot",
	displayName: "Robot",
	start: put("start", "awaiting_approval"),
	approveDesign: put("approveDesign", "completed"),
	requestChanges: put("requestChanges", "running"),
	stop: put("stop", "stopped"),
	pollStatus: async ({ dispatchId }) => {
		const phase = phases.get(dispatchId);
		const design = { currentStage: "plan", stageSummary: "An index per language", artifactDigest: "first", ...JSON.parse(readFileSync("REPORT", "utf8")) };
		return phase === undefined ? null : { externalRunId: dispatchId, phase, ...(phase === "completed" ? {} : design) };
	},
};
export default defineFacet((host) => {
	contribute(host, "test.robot", (self) => self.contribute(WorkHubExecutionProviders, robot));
});
`;
