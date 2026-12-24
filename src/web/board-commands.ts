// What the board does from the keyboard, as the page's commands: the owner can give each other keys, or none.

import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	ArrowDownwardIcon,
	ArrowUpwardIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	type Command,
	command,
	KeyboardIcon,
	SearchIcon,
	ViewColumn2Icon,
} from "@earendil-works/pi-roam/v1/web";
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

export const NewTask: Command = {
	id: workHubPlugin.id("board-new-task"),
	title: messages.message("commandNewTask"),
	icon: AddIcon,
	keys: ["c"],
};

export const FocusSearch: Command = {
	id: workHubPlugin.id("board-search"),
	title: messages.message("commandSearch"),
	icon: SearchIcon,
	keys: ["/"],
};

export const MoveTaskLeft: Command = {
	id: workHubPlugin.id("board-move-left"),
	title: messages.message("commandMoveLeft"),
	icon: ChevronLeftIcon,
	keys: ["["],
};

export const MoveTaskRight: Command = {
	id: workHubPlugin.id("board-move-right"),
	title: messages.message("commandMoveRight"),
	icon: ChevronRightIcon,
	keys: ["]"],
};

export const RaisePriority: Command = {
	id: workHubPlugin.id("board-priority-next"),
	title: messages.message("commandRaisePriority"),
	icon: ArrowUpwardIcon,
	keys: ["p"],
};

export const LowerPriority: Command = {
	id: workHubPlugin.id("board-priority-previous"),
	title: messages.message("commandLowerPriority"),
	icon: ArrowDownwardIcon,
	keys: ["shift+p"],
};

export const ShowShortcuts: Command = {
	id: workHubPlugin.id("board-shortcuts"),
	title: messages.message("commandShortcuts"),
	icon: KeyboardIcon,
	keys: ["shift+/"],
};

/** For the command menu: no key of its own. */
export const ToggleBoardView: Command = {
	id: workHubPlugin.id("board-toggle-view"),
	title: messages.message("commandToggleView"),
	icon: ViewColumn2Icon,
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
}
