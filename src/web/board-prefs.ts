import { bool, obj, oneOf } from "@earendil-works/pi-roam/v1";
import { plugin, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import {
	BOARD_VIEWS,
	type BoardDisplay,
	type BoardLayout,
	DEFAULT_DISPLAY,
	TASK_SORTS,
} from "../domain/board-display.ts";

const ViewSlot = plugin("minty.work-hub").pageSlot<BoardLayout>("board-view", {
	initial: "board",
	stored: { version: 1, schema: oneOf(...BOARD_VIEWS) },
});

const DisplaySlot = plugin("minty.work-hub").pageSlot<BoardDisplay>("board-display", {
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

/** Mounted only on the owner's board, never in the pane beside a chat. */
export const useBoardView = () => usePageSlot(ViewSlot);
export const useBoardDisplay = () => usePageSlot(DisplaySlot);

export const CHAT_WIDTHS = ["standard", "wide", "full"] as const;
export type ChatWidth = (typeof CHAT_WIDTHS)[number];
const ChatWidthSlot = plugin("minty.work-hub").pageSlot<ChatWidth>("chat-width", {
	initial: "standard",
	stored: { version: 1, schema: oneOf(...CHAT_WIDTHS) },
});

/** Only mounted by the owner's appearance hold and full-skin controls. */
export function useChatWidth(): readonly [ChatWidth, (width: ChatWidth) => void] {
	return usePageSlot(ChatWidthSlot);
}
