import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { commandsAt } from "@earendil-works/pi-roam/v1/web/kit";
import type { AnswerFootProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { gateInputOf } from "../src/domain/inbox-logic.ts";
import skin from "../src/web/appearance.module.css";
import { APPEARANCE_MODES, AppearanceSwitch, hubSkin, nextMode, SkinAnswerFoot } from "../src/web/appearance.tsx";
import { DetailDrawer } from "../src/web/detail-drawer.tsx";
import { GateApprovalForm, type GateApprovalFormProps } from "../src/web/inbox-request-form.tsx";
import workHubWeb from "../src/web.tsx";
import { aHub, aProject, aRun, askedForHub, aTask, closed, opened, SidePaneAlone } from "./web-kit.tsx";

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

const foot: AnswerFootProps = {
	answer: { key: "answer", markdown: "Do not render this" },
	time: { dateTime: "2026-12-25", label: "Today" },
	quote: () => {},
	arrived: true,
	copy: <span>Copy</span>,
	quoteButton: <span>Quote</span>,
	timeNode: <time>Today</time>,
	BuiltIn: () => <span>Pi footer</span>,
};

test("T163 only the unchanged built-in foot is mounted in hub, off and another person's chat", async () => {
	for (const owner of [true, false]) {
		const page = await opened(aHub(), { owner, address: "/", node: <AppearanceSwitch /> });
		if (owner) await page.screen.findByRole("group", { name: "Appearance" });
		const received: AnswerFootProps[] = [];
		function BuiltIn(props: AnswerFootProps) {
			received.push(props);
			return <span>Pi footer</span>;
		}
		for (const mode of owner ? ["hub", "off"] : ["off"]) {
			if (owner) await choose(mode);
			page.render(
				<>
					<AppearanceSwitch />
					<div data-foot-test="">
						<SkinAnswerFoot {...foot} BuiltIn={BuiltIn} />
					</div>
				</>,
			);
			await waitFor(() => assert.ok(document.querySelector("[data-foot-test]")));
			assert.equal(document.querySelector("[data-foot-test]")?.innerHTML, "<span>Pi footer</span>");
			assert.ok(received.length > 0);
			for (const props of received) {
				for (const key of ["answer", "time", "arrived", "copy", "quoteButton", "timeNode", "quote"] as const)
					assert.equal(props[key], foot[key], key);
				assert.equal(props.BuiltIn, BuiltIn);
			}
		}
		await closed();
	}
});

test("T164 the full foot puts time first and never reinterprets the answer", async () => {
	const page = await opened(aHub(), { address: "/", node: <SkinAnswerFoot {...foot} /> });
	await waitFor(() => assert.ok(full()));
	const footer = () => document.querySelector("[data-transcript-answer-foot]");
	assert.equal(footer()?.textContent, "TodayCopyQuote");
	assert.ok(footer()?.hasAttribute("data-arrived"));
	assert.equal(footer()?.firstElementChild?.tagName, "TIME");
	assert.equal(document.body.textContent?.includes(foot.answer.markdown), false);
	page.render(<SkinAnswerFoot {...foot} arrived={false} quoteButton={null} timeNode={null} />);
	await waitFor(() => assert.equal(footer()?.textContent, "Copy"));
	assert.equal(footer()?.hasAttribute("data-arrived"), false);
});

function assertStandard(page: Awaited<ReturnType<typeof opened>>) {
	assert.equal(full(), false);
	assert.equal(document.querySelectorAll("[data-hub-skin],[data-hub-appearance]").length, 0);
	assert.equal(appearanceCommand(), undefined);
	assert.equal(askedForHub(page), false);
}

test("T159 neither an unresolved person nor a non-owner gets a skin, command, controls or hub hold", async () => {
	const page = await pageStandIns(
		{
			as: { person: ids.person("guest"), name: "Guest", owner: false },
			builtIns: ["things", "transcript", "coding", "preferences"],
			facets: [{ name: "minty.work-hub", facet: workHubWeb }],
		},
		context,
	);
	try {
		page.frames.gate("");
		page.render(
			<>
				<p>Ready</p>
				<AppearanceSwitch />
				<SidePaneAlone />
				<GateApprovalForm {...gateProps()} />
			</>,
		);
		await page.screen.findByText("Ready");
		await waitFor(() => assert.ok(page.frames.held().length > 0));
		assertStandard(page);
		page.frames.release();
		await page.screen.findByText(/not available/i);
		assertStandard(page);
	} finally {
		await page.close(context);
	}
	assert.deepEqual(page.errors, []);
});

test("T161 an owner's page slot survives reopening and rejects unreadable, invalid or old records", async () => {
	const page = await opened(aHub());
	await page.screen.findByRole("group", { name: "Appearance" });
	await choose("hub");
	const key = Object.keys(window.localStorage).find((name) => name.includes("minty.work-hub.appearance"));
	assert.ok(key);
	const saved = window.localStorage.getItem(key);
	assert.ok(saved);
	const record = JSON.parse(saved);
	assert.equal(record.version, 1);
	assert.equal(record.value, "hub");
	await closed();
	const damaged = ["{", JSON.stringify({ ...record, value: "other" }), JSON.stringify({ ...record, version: 2 })];
	for (const value of [saved, ...damaged]) {
		const reopened = await opened(aHub(), { storage: { [key]: value } });
		await reopened.screen.findByRole("group", { name: "Appearance" });
		assert.equal(app()?.dataset.hubSkin, value === saved ? "hub" : "all");
		assert.equal(full(), value !== saved);
		await closed();
	}
});

test("T162 StrictMode cleanup removes the root class and command on owner loss and unmount", async () => {
	const person = { person: ids.person("anna"), name: "Anna", machineOwner: false, firstRole: null, roleCount: 0 };
	const page = await opened(aHub(), { people: [{ ...person, owner: true }] });
	await waitFor(() => assert.ok(full()));
	const element = root();
	assert.ok(page.rendered("AppearanceHold").length >= 2);
	page.behavior.setPiPeople([{ ...person, owner: false }]);
	await waitFor(() => assert.equal(full(), false));
	assert.equal(appearanceCommand(), undefined);
	assert.equal(document.querySelectorAll("[data-hub-skin],[data-hub-appearance]").length, 0);
	page.behavior.setPiPeople([{ ...person, owner: true }]);
	await waitFor(() => assert.ok(full()));
	await closed();
	assert.equal(element.classList.contains(skin.full), false);
});

const widths = () => ["chatWide", "chatFull"].filter((name) => skin[name] && root().classList.contains(skin[name]));
const chosen = () => document.querySelector<HTMLElement>("[data-hub-chat-width]")?.dataset.hubChatWidth;
const pressedWidths = () =>
	[...document.querySelectorAll("[data-hub-chat-width-option]")].map((option) => [
		option.textContent,
		option.getAttribute("aria-pressed"),
	]);
const widthKey = () => Object.keys(window.localStorage).find((name) => name.includes("minty.work-hub.chat-width"));
const widthCommand = () =>
	commandsAt(document.activeElement).find(({ command }) => command === "minty.work-hub.chat-width");

async function widen(width: string) {
	const button = document.querySelector(`[data-hub-chat-width-option="${width}"]`);
	assert.ok(button, width);
	fireEvent.click(button);
	await waitFor(() => assert.equal(chosen(), width));
}

test("T244 the owner chooses the chat's width under Appearance, one root class at most, and it is kept", async () => {
	const page = await opened(aHub());
	const group = within(await page.screen.findByRole("group", { name: "Chat width" }));
	assert.equal(group.getAllByRole("button").length, 3);
	const pressed = (width: string) => ["Standard", "Wide", "Full"].map((name) => [name, String(name === width)]);
	assert.deepEqual([chosen(), widths(), pressedWidths()], ["standard", [], pressed("Standard")]);
	await widen("wide");
	assert.deepEqual([widths(), pressedWidths()], [["chatWide"], pressed("Wide")]);
	await widen("full");
	assert.deepEqual([widths(), pressedWidths()], [["chatFull"], pressed("Full")]);
	await widen("standard");
	assert.deepEqual(widths(), []);
	await widen("wide");
	const key = widthKey();
	assert.ok(key);
	const saved = window.localStorage.getItem(key);
	assert.ok(saved);
	const { version, value } = JSON.parse(saved);
	assert.deepEqual([version, value], [1, "wide"]);
	await closed();
	assert.deepEqual(widths(), []);
	await opened(aHub(), { storage: { [key]: saved } });
	await waitFor(() => assert.deepEqual([chosen(), widths()], ["wide", ["chatWide"]]));
});

test("T245 without the whole of Pi Roam skinned the width is neither offered nor applied, but it is kept", async () => {
	await opened(aHub());
	await waitFor(() => assert.ok(app()));
	await widen("full");
	const key = widthKey();
	assert.ok(key);
	const saved = window.localStorage.getItem(key);
	assert.ok(saved);
	for (const mode of ["hub", "off"]) {
		await choose(mode);
		assert.deepEqual([chosen(), widths(), window.localStorage.getItem(key)], [undefined, [], saved]);
		await choose("all");
		assert.deepEqual([chosen(), widths()], ["full", ["chatFull"]]);
	}
	await closed();
	const guest = await opened(aHub(), { owner: false, storage: { [key]: saved } });
	await guest.screen.findByText(/not available/i);
	assert.deepEqual([chosen(), widths(), widthCommand()], [undefined, [], undefined]);
});

test("T246 the command steps through the widths while the whole of Pi Roam is skinned, and else does nothing", async () => {
	await opened(aHub());
	await waitFor(() => assert.ok(app()));
	for (const width of ["wide", "full", "standard"]) {
		const step = widthCommand();
		assert.ok(step);
		step.handler.run(undefined);
		await waitFor(() => assert.equal(chosen(), width));
	}
	for (const mode of ["hub", "off"]) {
		await choose(mode);
		assert.equal(widthCommand(), undefined);
		assert.deepEqual(widths(), []);
	}
});

test("T247 an appearance kept by 0.5.0 is read as it was", async () => {
	await opened(aHub());
	await waitFor(() => assert.ok(app()));
	await choose("hub");
	const key = Object.keys(window.localStorage).find((name) => name.includes("minty.work-hub.appearance"));
	assert.ok(key);
	const record = JSON.parse(window.localStorage.getItem(key) ?? "");
	await closed();
	for (const mode of APPEARANCE_MODES) {
		await opened(aHub(), { storage: { [key]: JSON.stringify({ ...record, value: mode }) } });
		await waitFor(() =>
			assert.equal(document.querySelector<HTMLElement>("[data-hub-appearance]")?.dataset.hubAppearance, mode),
		);
		assert.deepEqual([app()?.dataset.hubSkin, full(), widths()], [hubSkin(mode), mode === "all", []]);
		await closed();
	}
});
