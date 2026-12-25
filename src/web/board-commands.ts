import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import { type Command, command } from "@earendil-works/pi-roam/v1/web";
import { messages } from "../i18n/messages.ts";
import { workHubPlugin } from "../plugin.ts";

export const NextTask: Command = {
	id: workHubPlugin.id("board-next"),
	title: messages.message("commandNextTask"),
	keys: ["j"],
	repeats: true,
};

export const PreviousTask: Command = {
	id: workHubPlugin.id("board-previous"),
	title: messages.message("commandPreviousTask"),
	keys: ["k"],
	repeats: true,
};

export const NewTask: Command = {
	id: workHubPlugin.id("board-new-task"),
	title: messages.message("commandNewTask"),
	keys: ["c"],
};

export const FocusSearch: Command = {
	id: workHubPlugin.id("board-search"),
	title: messages.message("commandFocusSearch"),
	keys: ["/"],
};

export const MoveTaskLeft: Command = {
	id: workHubPlugin.id("board-move-left"),
	title: messages.message("commandMoveTaskLeft"),
	keys: ["["],
};

export const MoveTaskRight: Command = {
	id: workHubPlugin.id("board-move-right"),
	title: messages.message("commandMoveTaskRight"),
	keys: ["]"],
};

export const RaisePriority: Command = {
	id: workHubPlugin.id("board-priority-next"),
	title: messages.message("commandRaisePriority"),
	keys: ["p"],
};

export const LowerPriority: Command = {
	id: workHubPlugin.id("board-priority-previous"),
	title: messages.message("commandLowerPriority"),
	keys: ["shift+p"],
};

export const ShowShortcuts: Command = {
	id: workHubPlugin.id("board-shortcuts"),
	title: messages.message("commandShowShortcuts"),
	keys: ["shift+/"],
};

export const ToggleBoardView: Command = {
	id: workHubPlugin.id("board-toggle-view"),
	title: messages.message("commandToggleBoardView"),
};

export const SwitchChatWidth: Command = {
	id: workHubPlugin.id("chat-width"),
	title: messages.message("commandSwitchChatWidth"),
};

export function boardCommands(self: FacetSelf): void {
	command(self, NextTask);
	command(self, PreviousTask);
	command(self, NewTask);
	command(self, FocusSearch);
	command(self, MoveTaskLeft);
	command(self, MoveTaskRight);
	command(self, RaisePriority);
	command(self, LowerPriority);
	command(self, ShowShortcuts);
	command(self, ToggleBoardView);
	command(self, SwitchChatWidth);
}
