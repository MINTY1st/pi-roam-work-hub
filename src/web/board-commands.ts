// What the board does from the keyboard, as the page's commands: the owner can give each other keys, or none.

import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import { ArrowDownwardIcon, ArrowUpwardIcon, type Command, command } from "@earendil-works/pi-roam/v1/web";
import { messages } from "../i18n/messages.ts";
import { workHubPlugin } from "../plugin.ts";

export const NextTask: Command = {
	id: workHubPlugin.id("board-next"),
	title: messages.message("commandNextTask"),
	icon: ArrowDownwardIcon,
	keys: ["j"],
	repeats: true,
};

export const PreviousTask: Command = {
	id: workHubPlugin.id("board-previous"),
	title: messages.message("commandPreviousTask"),
	icon: ArrowUpwardIcon,
	keys: ["k"],
	repeats: true,
};

export function boardCommands(self: FacetSelf): void {
	command(self, NextTask);
	command(self, PreviousTask);
}
