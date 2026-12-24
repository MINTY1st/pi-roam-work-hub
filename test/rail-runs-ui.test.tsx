// The coding rail's group of the runs under way: read from the hub that the page holds, and only for its owner.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, test } from "node:test";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import type { DevflowRunId } from "../src/contract.ts";
import { type DevflowRun, WorkHubRemote } from "../src/own.ts";
import { hubPath } from "../src/web/hub-kit.tsx";
import { becomes, drawn, SYNCED } from "./board-page-kit.ts";
import {
	admission,
	aHub,
	aProject,
	aRun,
	askedForHub,
	aTask,
	closed,
	has,
	hub,
	hubCalls,
	opened,
	Rail,
	RUN,
	task,
} from "./web-kit.tsx";

afterEach(closed);

const PR = "https://github.com/example/search/pull/7";
const GROUP = "[data-hub-rail-runs]";
const run = (name: string, more: Partial<DevflowRun> = {}) =>
	aRun({ runId: name as DevflowRunId, title: `Run ${name}`, managed: true, executionState: "running", ...more });
const AT_GATE = { executionState: "awaiting_approval", gateStatus: "awaiting_approval" } as const;
const OVER = { executionState: "completed", gateStatus: "completed" } as const;
const RUNS = [
	run("going"),
	run("failed", { executionState: "failed" }),
	run("back", { executionState: "changes_requested", gateStatus: "changes_requested" }),
	run("gate", AT_GATE),
	run("over", OVER),
];
const hubOf = (devflows: readonly DevflowRun[]) =>
	aHub({ projects: [aProject()], tasks: [aTask("one", { sessionId: "session-9" })], devflows: [...devflows] });
const railed = (devflows: readonly DevflowRun[], opening: Parameters<typeof opened>[1] = {}) =>
	opened(hubOf(devflows), { address: "/", node: <Rail part="rail-runs" />, ...opening });
const rows = () => [...document.querySelectorAll<HTMLElement>("[data-hub-rail-run]")];
const rowOf = (name: string) => document.querySelector<HTMLElement>(`[data-hub-rail-run="${name}"]`);
const shown = () => becomes(() => has(GROUP), true);

function Sections() {
	const own = (useRegistry(CodingRailSections) ?? []).filter(({ part }) => part.startsWith("minty.work-hub."));
	const told = own.map(({ component: _component, ...section }) => section);
	return <p data-sections="">{JSON.stringify(told)}</p>;
}

test("T232 the rail's body has a group of the runs under way, those that wait for the owner first, each a link to its page", async () => {
	await railed(RUNS, {
		node: (
			<>
				<Sections />
				<Rail part="rail-runs" />
			</>
		),
	});
	await shown();
	const sections = JSON.parse(document.querySelector("[data-sections]")?.textContent ?? "[]");
	assert.deepEqual(
		sections.find(({ part }: { readonly part: string }) => part === "minty.work-hub.rail-runs"),
		{ slot: "body", part: "minty.work-hub.rail-runs", order: 30 },
	);
	const label = document.querySelector(`${GROUP} [id]`);
	assert.equal(label?.textContent, "Work Hub");
	assert.equal(document.querySelector(GROUP)?.getAttribute("aria-labelledby"), label?.id);
	assert.deepEqual(
		rows().map((row) => {
			const link = row.querySelector("a");
			return [
				link?.getAttribute("aria-label"),
				link?.getAttribute("href"),
				row.querySelector("[data-hub-execution-state]")?.textContent,
			];
		}),
		[
			["gate", "Awaiting approval"],
			["back", "Changes requested"],
			["failed", "Failed"],
			["going", "Running"],
		].map(([name, state]) => [
			`Run ${name}, ${state}`,
			hubPath({ view: "devflow", runId: name as DevflowRunId }),
			state,
		]),
	);
});

test("T233 a run's second line has only what is known: its branch, pull request, checks and session", async () => {
	const lineOf = (name: string) => {
		const line = rowOf(name)?.querySelector("[data-hub-rail-facts]");
		if (line === null || line === undefined) return null;
		const links = [...line.querySelectorAll("a")].map((link) => link.getAttribute("aria-label"));
		return { words: line.textContent, buttons: line.querySelectorAll("button").length, links };
	};
	const bare = { branch: "" };
	await railed([
		run("all", {
			branch: "feat/pay-v2",
			prUrl: PR,
			prSync: { ...SYNCED, checksPassed: 5, checksTotal: 6, mergeConflict: "conflicting" },
			taskId: task("one"),
		}),
		run("none", bare),
		run("words", { ...bare, prSync: { ...SYNCED, ciStatus: "none", checksPassed: 0, checksTotal: 0 } }),
		run("odd", {
			...bare,
			prUrl: "http://github.com/example/search/pull/7",
			prSync: { ...SYNCED, ciStatus: "unknown", checksPassed: 0, checksTotal: 0 },
		}),
		run("link", { ...bare, prUrl: PR, sessionId: "not a session" }),
	]);
	await shown();
	assert.deepEqual(lineOf("all"), {
		words: "feat/pay-v2PR OpenCI 5/6",
		buttons: 1,
		links: ["Open pull request", "Open session"],
	});
	assert.equal(rowOf("all")?.querySelector("code")?.title, "feat/pay-v2");
	assert.ok(rowOf("all")?.querySelector('[aria-label="Merge conflict"]'));
	assert.ok(rowOf("all")?.querySelector('button[aria-label="Copy branch name"]'));
	const link = rowOf("all")?.querySelector(`a[href="${PR}"]`);
	assert.deepEqual([link?.getAttribute("target"), link?.getAttribute("rel")], ["_blank", "noopener noreferrer"]);
	assert.equal(lineOf("none"), null);
	assert.deepEqual(lineOf("words"), { words: "PR OpenNo CI checks", buttons: 0, links: [] });
	assert.deepEqual(lineOf("odd"), { words: "PR Open", buttons: 0, links: [] });
	assert.deepEqual(lineOf("link"), { words: "", buttons: 0, links: ["Open pull request"] });
	assert.doesNotMatch(document.querySelector(GROUP)?.textContent ?? "", /—|不明|N\/A|unknown/i);
});

test("T234 with nothing under way there is no group, not even its name; over five, the rest are counted", async () => {
	await railed([run("over", OVER), run("off", { executionState: "stopped" })]);
	await drawn();
	assert.equal(document.querySelector("[data-rail]")?.textContent, "");
	hub.set(hubOf([]));
	await drawn();
	assert.equal(document.querySelector("[data-rail]")?.textContent, "");
	hub.set(hubOf(["1", "2", "3", "4", "5", "6", "7"].map((name) => run(name))));
	await shown();
	assert.equal(rows().length, 5);
	const more = document.querySelector(`${GROUP} [data-hub-rail-more]`);
	assert.deepEqual(
		[more?.textContent, more?.getAttribute("href")],
		["2 more", hubPath({ view: "devflow", runId: null })],
	);
	hub.set(hubOf(["1", "2", "3", "4", "5"].map((name) => run(name))));
	await becomes(() => has("[data-hub-rail-more]"), false);
});

test("T235 what the hub says next shows at once: a gate, a pull request, and a run that is over", async () => {
	await railed([run("one"), run("two")]);
	await shown();
	const state = () => rowOf("one")?.querySelector("[data-hub-execution-state]")?.textContent;
	assert.equal(state(), "Running");
	hub.set(hubOf([run("one", AT_GATE), run("two")]));
	await becomes(state, "Awaiting approval");
	assert.equal(rowOf("one")?.dataset.tone, "warning");
	assert.equal(rowOf("two")?.dataset.tone, undefined);
	hub.set(hubOf([run("one", { ...AT_GATE, prUrl: PR, prSync: SYNCED }), run("two")]));
	await becomes(() => /PR Open/.test(rowOf("one")?.textContent ?? ""), true);
	hub.set(hubOf([run("one", OVER), run("two")]));
	await becomes(() => rows().map((row) => row.dataset.hubRailRun), ["two"]);
});

test("T236 no one but an owner whose hub is there gets a group, and for an owner it holds the hub no second time", async () => {
	const guest = await railed(RUNS, { owner: false });
	await drawn();
	assert.deepEqual([has(GROUP), askedForHub(guest)], [false, false]);
	await closed();
	const holds = async (node: Parameters<typeof railed>[1] = {}) => {
		const page = await railed(RUNS, node);
		await becomes(() => has("[data-hub-approvals]"), true);
		await drawn();
		const asked = page.frames.sent().filter((frame) => JSON.stringify(frame).includes(WorkHubRemote.name)).length;
		await closed();
		return asked;
	};
	const before = await holds({ node: <Rail /> });
	assert.ok(before > 0);
	assert.equal(
		await holds({
			node: (
				<>
					<Rail />
					<Rail part="rail-runs" />
				</>
			),
		}),
		before,
	);
	await railed(RUNS);
	await shown();
	admission.set(false);
	await becomes(() => has(GROUP), false);
});

test("T237 nothing in the group calls the hub, and the rail's own rows, menus and views stay Pi Roam's", async () => {
	const page = await railed([run(RUN, { prUrl: PR, prSync: SYNCED, sessionId: "session-1" })]);
	await shown();
	for (const part of document.querySelectorAll<HTMLElement>(`${GROUP} :is(a, button)`)) {
		// How long a copy button says "Copied" comes from Elanor's CSS, which the page tests don't load.
		part.style.setProperty("--semantic-duration-confirmation", "2s");
		part.addEventListener("click", (event) => event.preventDefault(), { once: true });
		await page.user.click(part);
	}
	await drawn();
	assert.deepEqual(hubCalls(page), []);
	const sources = readdirSync("src", { recursive: true, encoding: "utf8" })
		.filter((name) => /\.tsx?$/.test(name))
		.map((name) => readFileSync(`src/${name}`, "utf8"))
		.join("\n");
	assert.doesNotMatch(sources, /\bRail(?:Row|Foot)?View\b|CodingRail(?:Rows|Actions)\b/);
	assert.deepEqual(sources.match(/componentOf\(\w+/g), ["componentOf(AnswerFoot"]);
});
