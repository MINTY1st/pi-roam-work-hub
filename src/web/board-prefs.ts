// What the owner chose for this device: how the board shows its tasks, and how wide a chat is. Each choice is kept on its own.

import { bool, obj, oneOf } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";
import {
	BOARD_VIEWS,
	type BoardDisplay,
	type BoardLayout,
	DEFAULT_DISPLAY,
	TASK_SORTS,
} from "../domain/board-display.ts";

const { pageSlot } = plugin("minty.work-hub");

export const BoardViewSlot = pageSlot<BoardLayout>("board-view", {
	initial: "board",
	stored: { version: 1, schema: oneOf(...BOARD_VIEWS) },
});

export const BoardDisplaySlot = pageSlot<BoardDisplay>("board-display", {
	initial: DEFAULT_DISPLAY,
	stored: {
		version: 1,
		schema: obj({
			sort: oneOf(...TASK_SORTS),
			showsPriority: bool(),
			showsDue: bool(),
			showsTags: bool(),
			hidesEmptyColumns: bool(),
		}),
	},
});

export const CHAT_WIDTHS = ["standard", "wide", "full"] as const;
export type ChatWidth = (typeof CHAT_WIDTHS)[number];

export const ChatWidthSlot = pageSlot<ChatWidth>("chat-width", {
	initial: "standard",
	stored: { version: 1, schema: oneOf(...CHAT_WIDTHS) },
});
