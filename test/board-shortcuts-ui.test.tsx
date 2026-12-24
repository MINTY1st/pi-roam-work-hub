// The board's keys as people read them: a line for each thing the board does from the keyboard, in both languages.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { KeyRules } from "@earendil-works/pi-roam/v1/web/kit";
import workHubWeb from "../src/web.tsx";
import { becomes, openedBoard, press } from "./board-page-kit.ts";
import { aTask, closed, has } from "./web-kit.tsx";

afterEach(closed);

const LIST = "[data-hub-shortcuts]";
const NONE = new Map();

/** The owner's own keys: n for the next task, and none for a new one. */
const ownKeys = defineFacet((_host, self) => {
	const person = new Map([
		["minty.work-hub.board-next", { add: ["n"], remove: ["j"] }],
		["minty.work-hub.board-new-task", { remove: ["c"] }],
	]);
	self.contribute(KeyRules, { admin: NONE, pi: NONE, person });
});

/** The list's lines: what each does, and its keys. */
const lines = () =>
	[...document.querySelectorAll(`${LIST} dl > div`)].map((line) => [
		line.querySelector("dt")?.textContent,
		line.querySelector("dd")?.textContent,
	]);

for (const [language, unset, changing, names] of [
	[
		"en",
		"Not set",
		"You can change the keys in Pi Roam's settings.",
		[
			"Next / previous task",
			"Around the board",
			"Open the task",
			"Close what is open",
			"New task",
			"Search tasks",
		].concat("Move to the previous / next column", "Raise / lower the priority", "Show these keys"),
	],
	[
		"ja",
		"未割り当て",
		"キーは Pi Roam の設定で変更できます。",
		[
			"次／前のタスク",
			"ボード内を移動",
			"タスクを開く",
			"開いているものを閉じる",
			"新しいタスク",
			"タスクを検索",
		].concat("前／次の列へ移動", "優先度を上げる／下げる", "この一覧を表示"),
	],
] as const) {
	test(`T214 the ${language} list names every key as it is now, and where to change it`, async () => {
		const facets = [
			{ name: "minty.work-hub", facet: workHubWeb },
			{ name: "test.keys", facet: ownKeys },
		];
		await openedBoard([aTask("a1")], { language, facets });
		press("?");
		await becomes(() => has(LIST), true);
		assert.deepEqual(lines(), [
			[names[0], "N / K"],
			[names[1], "↑ / ↓ / ← / →"],
			[names[2], "Enter / Space"],
			[names[3], "Esc"],
			[names[4], unset],
			[names[5], "/"],
			[names[6], "[ / ]"],
			[names[7], "P / Shift+P"],
			[names[8], "Shift+/"],
		]);
		assert.equal(document.querySelectorAll(`${LIST} kbd`).length, 15);
		assert.equal(document.querySelector(`${LIST} p`)?.textContent, changing);
	});
}
