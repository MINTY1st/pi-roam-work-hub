// An owner's first steps on stand-ins: the sample from an empty hub, and a run or a brief with its preset.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { waitFor } from "@testing-library/dom";
import { hubPath } from "../hub-kit.tsx";
import type { WorkHubRoute } from "../work-hub-route.ts";
import { aHub, aProject, closed, hub, hubCalls, opened, PROJECT } from "./web-kit.tsx";

afterEach(closed);

const SOON = { timeout: 5000 };
const buttons = (name: string) =>
	[...document.querySelectorAll("button")].filter(({ textContent }) => textContent?.trim() === name);

/** Loads the sample from the empty view at `route`; the offer goes once there is a project. */
async function loadsSampleFrom(route: WorkHubRoute): Promise<void> {
	const page = await opened(aHub(), { route, answers: () => ({ projectId: PROJECT, created: true }) });
	await waitFor(() => assert.equal(buttons("Load sample project").length, 1), SOON);
	const links = [...document.querySelectorAll("main a")].map((link) => link.getAttribute("href"));
	assert.ok(links.includes(hubPath({ view: "handoff" })), "the way to a brief");
	buttons("Load sample project")[0]?.click();
	await waitFor(() => assert.deepEqual(hubCalls(page), [["loadSampleProject", {}]]), SOON);
	hub.set(aHub({ projects: [aProject()] }));
	await waitFor(() => assert.equal(buttons("Load sample project").length, 0), SOON);
}

it("T063 an empty overview offers the sample at one click, until there is a project", async () => {
	await loadsSampleFrom({ view: "overview" });
});

it("T064 the empty list of projects offers it too", async () => {
	await loadsSampleFrom({ view: "projects" });
});
