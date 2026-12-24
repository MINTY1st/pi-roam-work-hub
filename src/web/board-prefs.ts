// What the owner chose for this device: how the board shows its tasks. Each choice is kept on its own.

import { oneOf } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";
import { BOARD_VIEWS, type BoardLayout } from "../domain/board-display.ts";

const { pageSlot } = plugin("minty.work-hub");

export const BoardViewSlot = pageSlot<BoardLayout>("board-view", {
	initial: "board",
	stored: { version: 1, schema: oneOf(...BOARD_VIEWS) },
});
