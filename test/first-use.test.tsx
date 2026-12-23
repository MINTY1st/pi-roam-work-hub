// An owner's first steps on stand-ins: the sample from an empty hub, and a run or a brief with its preset.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { userEvent } from "@testing-library/user-event";
import { firstStages } from "../devflow-logic.ts";
import { hubPath } from "../hub-kit.tsx";
import { PIPELINE_PRESETS, type PipelinePreset, PRESET_STAGES } from "../own.ts";
import type { WorkHubRoute } from "../work-hub-route.ts";
import { aHub, aProject, aRun, closed, hub, hubCalls, opened, PROJECT, RUN } from "./web-kit.tsx";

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

const PRESET_NAMES = {
	simple: "Simple (3 stages)",
	standard: "Standard (5 stages)",
	two_stage: "Two-stage review (6 stages)",
} as const;

/** Picks a preset in the dropdown of the form named `name`. */
async function pickPreset(page: Awaited<ReturnType<typeof opened>>, name: string, preset: PipelinePreset) {
	const form = within(page.screen.getByRole("form", { name }));
	await waitFor(() => assert.equal(form.queryAllByRole("combobox", { name: "Pipeline preset" }).length, 1), SOON);
	const field = form.getByRole("combobox", { name: "Pipeline preset" });
	assert.equal(field.textContent, PRESET_NAMES.standard);
	const user = userEvent.setup();
	await user.click(field);
	await user.click(await page.screen.findByRole("option", { name: PRESET_NAMES[preset] }));
	await waitFor(() => assert.equal(field.textContent, PRESET_NAMES[preset]), SOON);
}

it("T065 a new run takes the preset that was picked", async () => {
	const page = await opened(aHub({ projects: [aProject()] }), { route: { view: "devflow", runId: null } });
	fireEvent.click(await page.screen.findByRole("button", { name: "New pipeline run" }));
	await page.screen.findByRole("form", { name: "New pipeline run" });
	await pickPreset(page, "New pipeline run", "simple");
	fireEvent.change(page.screen.getByLabelText(/^Title/), { target: { value: "Index" } });
	fireEvent.click(page.screen.getByRole("button", { name: "Save" }));
	const draft = { projectId: PROJECT, title: "Index", branch: "", preset: "simple", sessionId: null };
	await waitFor(() => assert.deepEqual(hubCalls(page), [["createDevflow", draft]]), SOON);
});

for (const preset of PIPELINE_PRESETS) {
	it(`T065 a ${preset} run shows its preset and stages, and its gate takes both decisions`, async () => {
		const stages = firstStages(preset);
		const stage = PRESET_STAGES[preset][0];
		const run = aRun({ preset, stages, currentStage: stage, gateStatus: "awaiting_approval" });
		const page = await opened(aHub({ projects: [aProject()], devflows: [run] }), {
			route: { view: "devflow", runId: null },
		});
		const steps = within(await page.screen.findByRole("list", { name: "Stages of Index rebuild" }));
		assert.equal(steps.getAllByRole("listitem").length, { simple: 3, standard: 5, two_stage: 6 }[preset]);
		assert.equal(document.querySelector(`[data-hub-preset="${preset}"]`)?.textContent, PRESET_NAMES[preset]);
		fireEvent.click(page.screen.getByRole("button", { name: "Approve" }));
		const decision = { runId: RUN, stage, overrideMustFix: false };
		const approved = ["decideGate", { ...decision, note: "", action: "approve" }];
		await waitFor(() => assert.deepEqual(hubCalls(page), [approved]), SOON);
		fireEvent.change(page.screen.getByLabelText(/^Note/), { target: { value: "Shorter" } });
		const sendBack = page.screen.getByRole<HTMLButtonElement>("button", { name: "Request changes" });
		await waitFor(() => assert.equal(sendBack.disabled, false), SOON);
		fireEvent.click(sendBack);
		const sentBack = ["decideGate", { ...decision, note: "Shorter", action: "request_changes" }];
		await waitFor(() => assert.deepEqual(hubCalls(page), [approved, sentBack]), SOON);
	});
}
