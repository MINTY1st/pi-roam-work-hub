import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { fireEvent, waitFor } from "@testing-library/dom";
import { aHub, aProject, aTask, closed, has, opened } from "./web-kit.tsx";

afterEach(closed);

const detailed = aTask("one", {
	column: "in_progress",
	priority: "high",
	dueDate: "2001-01-01",
	tags: ["speed", "search", "index", "web"],
});
const sample = aHub({ projects: [aProject()], tasks: [detailed, aTask("two")] });
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const textOf = (selector: string) => document.querySelector(selector)?.textContent ?? "";
const first = '[data-hub-task="one"]';

async function chooseView(name: "Board" | "List") {
	const button = all("[data-hub-view] button").find((item) => item.textContent === name);
	assert.ok(button, name);
	fireEvent.click(button);
	await waitFor(() => assert.ok(has(`[data-hub-view="${name.toLowerCase()}"]`)));
}

it("T225 the original board switches to one list group per column and back", async () => {
	const page = await opened(sample);
	await page.screen.findByText(detailed.title);
	assert.equal(all("[data-hub-column]").length, 4);
	assert.match(textOf(first), /High.*2001-01-01/);
	assert.doesNotMatch(textOf(first), /speed/);
	assert.ok(has('[data-hub-view="board"]'));
	await chooseView("List");
	const groups = all("[data-hub-list-group][data-hub-column]");
	assert.deepEqual(
		groups.map((group) => group.querySelector("h2")?.textContent),
		["Backlog (1)", "In progress (1)", "Review (0)", "Done (0)"],
	);
	assert.deepEqual(
		groups.map((group) => group.querySelectorAll("ul > li[data-hub-row]").length),
		[1, 1, 0, 0],
	);
	await chooseView("Board");
	assert.equal(has("[data-hub-row]"), false);
	assert.equal(all("[data-hub-column] [data-hub-task]").length, 2);
});
