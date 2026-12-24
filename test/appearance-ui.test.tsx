import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { commandsAt } from "@earendil-works/pi-roam/v1/web/kit";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { gateInputOf } from "../src/domain/inbox-logic.ts";
import skin from "../src/web/appearance.module.css";
import { APPEARANCE_MODES, AppearanceSwitch, hubSkin, nextMode } from "../src/web/appearance.tsx";
import { DetailDrawer } from "../src/web/detail-drawer.tsx";
import { GateApprovalForm, type GateApprovalFormProps } from "../src/web/inbox-request-form.tsx";
import { aHub, aProject, aRun, aTask, closed, opened, SidePaneAlone } from "./web-kit.tsx";

afterEach(closed);

test("T157 the command cycles all, hub, off; Standard leaves no scope", () => {
	assert.deepEqual(APPEARANCE_MODES, ["all", "hub", "off"]);
	assert.deepEqual(APPEARANCE_MODES.map(nextMode), ["hub", "off", "all"]);
	assert.deepEqual(APPEARANCE_MODES.map(hubSkin), ["all", "hub", undefined]);
});
const root = () => document.documentElement;
const full = () => root().classList.contains(skin.full);
const navigation = 'nav[aria-label="Work Hub views"]';
const app = () => document.querySelector(navigation)?.parentElement;

test("T158 an owner's first page skins the shell and the app", async () => {
	await opened(aHub());
	await waitFor(() => assert.ok(app()));
	assert.equal(full(), true);
	assert.equal(app()?.dataset.hubSkin, "all");
});

async function choose(mode: string) {
	const button = document.querySelector(`[data-hub-appearance-option="${mode}"]`);
	assert.ok(button, mode);
	fireEvent.click(button);
	await waitFor(() => assert.ok(document.querySelector(`[data-hub-appearance="${mode}"]`)));
}

test("T160 one click scopes the skin, without disturbing other root settings", async () => {
	await opened(aHub());
	await waitFor(() => assert.ok(app()));
	root().classList.add("host");
	root().dataset.colorScheme = "dark";
	root().style.cssText = "font-size: 125%; --rail-width: 20rem;";
	const original = root().style.cssText;
	for (const mode of ["hub", "off", "all"]) {
		await choose(mode);
		assert.equal(app()?.dataset.hubSkin, mode === "off" ? undefined : mode);
		assert.equal(full(), mode === "all");
		assert.equal(root().classList.contains("host"), true);
		assert.equal(root().dataset.colorScheme, "dark");
		assert.equal(root().style.cssText, original);
		if (mode === "off") assert.equal(document.querySelectorAll("[data-hub-skin]").length, 0);
	}
});

const appearanceCommand = () =>
	commandsAt(document.activeElement).find(({ command }) => command === "minty.work-hub.appearance");

test("T166 the owner's page command cycles appearance away from the hub too", async () => {
	await opened(aHub(), { address: "/", node: <AppearanceSwitch /> });
	await waitFor(() => assert.ok(full()));
	assert.ok(appearanceCommand());
	for (const mode of ["hub", "off", "all"]) {
		const choice = appearanceCommand();
		assert.ok(choice);
		choice.handler.run(undefined);
		await waitFor(() => assert.ok(document.querySelector(`[data-hub-appearance="${mode}"]`)));
		assert.equal(full(), mode === "all");
	}
});

test("T168 decorative marks preserve column counts and the card's controls in every mode", async () => {
	const page = await opened(aHub({ projects: [aProject()], tasks: [aTask("one")] }));
	const button = await page.screen.findByRole("button", { name: "Task one" });
	const issue = document.querySelector("[data-hub-issue-key]")?.textContent;
	assert.ok(issue);
	for (const mode of APPEARANCE_MODES) {
		await choose(mode);
		const columns = [...document.querySelectorAll("section[aria-label][data-hub-column]")];
		assert.deepEqual(
			columns.map((column) => column.ariaLabel),
			["Backlog", "In progress", "Review", "Done"],
		);
		for (const [index, column] of columns.entries()) {
			const heading = column.querySelector("h2");
			assert.equal(heading?.textContent, `${column.ariaLabel} (${index === 0 ? 1 : 0})`);
			assert.equal(heading?.querySelectorAll('span[aria-hidden="true"]').length, 1);
		}
		assert.equal(button.getAttribute("aria-haspopup"), "dialog");
		const card = button.closest('[data-hub-task="one"]');
		assert.equal(card?.querySelector("[data-hub-issue-key]")?.textContent, issue);
		assert.ok(card?.querySelector('[aria-label="Move Task one to In progress"]'));
	}
});

function gateProps(): GateApprovalFormProps {
	return {
		request: "gate-request" as GateApprovalFormProps["request"],
		workspace: ids.workspace("home"),
		place: "Home",
		openSheet: () => {},
		input: gateInputOf(aRun(), aProject()),
		why: "",
		asker: "Plugin",
		mine: undefined,
		progress: { answered: 0, declined: 0, of: 1 },
		compact: false,
		status: "open",
		canAnswer: true,
		pending: false,
		failed: false,
		refreshing: false,
		draft: undefined,
		setDraft: () => {},
		answer: async () => {},
		decline: async () => {},
	};
}

test("T167 skins the side pane, inbox gate and all three portalled drawers independently of the shell", async () => {
	for (const kind of ["task", "spec", "handoff"] as const) {
		const control = <AppearanceSwitch />;
		const page = await opened(aHub(), {
			address: "/",
			node: (
				<>
					{control}
					<SidePaneAlone />
					<GateApprovalForm {...gateProps()} />
				</>
			),
		});
		await waitFor(() => assert.ok(document.querySelector("[data-hub-side-pane]")));
		for (const mode of APPEARANCE_MODES) {
			await choose(mode);
			const expected = mode === "off" ? null : mode;
			for (const selector of ["[data-hub-side-pane]", "[data-hub-gate-request]"])
				assert.equal(document.querySelector(selector)?.getAttribute("data-hub-skin"), expected, selector);
		}
		page.render(
			<>
				{control}
				<DetailDrawer kind={kind} detail={{ isOpen: true, onOpenChange: () => {} }}>
					<p>Detail</p>
				</DetailDrawer>
			</>,
		);
		await page.screen.findByText("Detail");
		for (const mode of APPEARANCE_MODES) {
			await choose(mode);
			assert.equal(
				document.querySelector(`[data-hub-drawer="${kind}"]`)?.getAttribute("data-hub-skin"),
				mode === "off" ? null : mode,
			);
		}
		await closed();
	}
});

for (const [language, name, note, labels] of [
	["en", "Appearance", "Kept on this device.", ["All of Pi Roam", "Work Hub only", "Standard"]],
	["ja", "外観", "この端末に保存されます。", ["Pi Roam 全体", "Work Hub のみ", "標準"]],
] as const) {
	test(`T165 the ${language} navigation names all options, even in Standard`, async () => {
		const page = await opened(aHub(), { language });
		const group = await page.screen.findByRole("group", { name });
		assert.equal(group.closest("nav")?.ariaLabel, language === "en" ? "Work Hub views" : "Work Hub の画面");
		assert.ok(within(group).getByText(note));
		const options = within(group).getAllByRole("button");
		assert.deepEqual(
			options.map((button) => button.textContent),
			labels,
		);
		for (const [index, mode] of APPEARANCE_MODES.entries()) {
			await choose(mode);
			assert.deepEqual(
				options.map((button) => button.getAttribute("aria-pressed")),
				options.map((_, at) => String(index === at)),
			);
			const label = labels[index];
			assert.equal(page.screen.queryAllByRole("button", { name: label }).length, 1);
			assert.equal(page.screen.queryAllByRole("link", { name: label }).length, 0);
		}
	});
}
