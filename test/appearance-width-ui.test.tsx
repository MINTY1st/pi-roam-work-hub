import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { fireEvent, waitFor } from "@testing-library/dom";
import skin from "../src/web/appearance.module.css";
import { AppearanceSwitch } from "../src/web/appearance.tsx";
import workHubWeb from "../src/web.tsx";
import { aHub, closed, opened } from "./web-kit.tsx";

afterEach(closed);

const widthClasses = () =>
	[skin.chatWide, skin.chatFull].filter((name) => document.documentElement.classList.contains(name));
const widthGroup = () => document.querySelector("[data-hub-chat-width]");

async function select(kind: "appearance" | "chat-width", value: string) {
	const choice = document.querySelector(`[data-hub-${kind}-option="${value}"]`);
	assert.ok(choice, value);
	fireEvent.click(choice);
	await waitFor(() => assert.ok(document.querySelector(`[data-hub-${kind}="${value}"]`)));
}

function assertWidth(width: string) {
	const choices = [...document.querySelectorAll("[data-hub-chat-width-option]")];
	assert.deepEqual(
		choices.map((choice) => choice.textContent),
		["Standard", "Wide", "Full"],
	);
	assert.deepEqual(
		choices
			.filter((choice) => choice.getAttribute("aria-pressed") === "true")
			.map((choice) => choice.getAttribute("data-hub-chat-width-option")),
		[width],
	);
	assert.deepEqual(widthClasses(), width === "standard" ? [] : [width === "wide" ? skin.chatWide : skin.chatFull]);
}

test("T244 the owner's chat width has three exclusive choices, one root scope and its own v1 record", async () => {
	const page = await opened(aHub());
	await page.screen.findByRole("group", { name: "Appearance" });
	assert.equal(widthGroup()?.ariaLabel, "Chat width");
	assertWidth("standard");
	for (const width of ["wide", "full", "standard", "wide"]) {
		await select("chat-width", width);
		assertWidth(width);
	}
	const key = Object.keys(window.localStorage).find((name) => name.includes("minty.work-hub.chat-width"));
	assert.ok(key);
	const saved = window.localStorage.getItem(key);
	assert.ok(saved);
	const record = JSON.parse(saved);
	assert.equal(record.version, 1);
	assert.equal(record.value, "wide");
	await closed();
	const reopened = await opened(aHub(), { storage: { [key]: saved } });
	await reopened.screen.findByRole("group", { name: "Chat width" });
	assertWidth("wide");
});

test("T245 hub and off suspend the chosen width; another person never reads it", async (testing) => {
	const page = await opened(aHub());
	await page.screen.findByRole("group", { name: "Chat width" });
	await select("chat-width", "full");
	for (const mode of ["hub", "off"]) {
		await select("appearance", mode);
		assert.equal(widthGroup() === null, true);
		assert.deepEqual(widthClasses(), []);
		await select("appearance", "all");
		assertWidth("full");
	}
	await closed();
	const guest = await pageStandIns(
		{
			as: { person: ids.person("guest"), name: "Guest", owner: false },
			builtIns: ["things", "transcript", "coding", "preferences"],
			facets: [{ name: "minty.work-hub", facet: workHubWeb }],
		},
		context,
	);
	try {
		const reads = testing.mock.method(window.Storage.prototype, "getItem");
		guest.render(
			<>
				<p>Guest</p>
				<AppearanceSwitch />
			</>,
		);
		await guest.screen.findByText("Guest");
		assert.deepEqual(
			reads.mock.calls.filter(({ arguments: [key] }) => key.includes("minty.work-hub.chat-width")),
			[],
		);
		assert.equal(widthGroup() === null, true);
		assert.deepEqual(widthClasses(), []);
	} finally {
		await guest.close(context);
	}
	assert.deepEqual(guest.errors, []);
});
