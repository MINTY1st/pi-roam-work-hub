import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, test } from "node:test";
import { useMessageText, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { Commands } from "@earendil-works/pi-roam/v1/web/kit";
import { aHub, closed, opened } from "./web-kit.tsx";

afterEach(closed);

function BoardCommands() {
	const text = useMessageText();
	const declared = useRegistry(Commands);
	return [...(declared?.values() ?? [])].map(({ value }) =>
		/^minty\.work-hub\.(board-|chat-width)/.test(value.id) ? (
			<span data-command={value.id} key={value.id}>
				{text(value.title)}
			</span>
		) : null,
	);
}

test("T216 eleven localized Work Hub commands use Pi's dispatcher, never global key listeners", async () => {
	for (const file of readdirSync("src", { recursive: true, encoding: "utf8" }).filter((path) =>
		/\.tsx?$/.test(path),
	)) {
		assert.doesNotMatch(
			readFileSync(`src/${file}`, "utf8"),
			/addEventListener\(\s*["']keydown|(?:window|document)\.onkeydown/,
		);
	}
	for (const language of ["en", "ja"]) {
		await opened(aHub(), { language, node: <BoardCommands /> });
		const labels = [...document.querySelectorAll<HTMLElement>("[data-command]")];
		assert.equal(labels.length, 11);
		assert.equal(new Set(labels.map((label) => label.dataset.command)).size, 11);
		for (const label of labels) assert.match(label.textContent ?? "", /^Work Hub: .+/);
		await closed();
	}
});
