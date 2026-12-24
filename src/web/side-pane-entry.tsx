// How a session's chat gets the hub beside it: an entry in its "+" menu and a command, for an owner only.

import { contribute, type FacetHost, type FacetSelf, Me, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { type Command, command, useCommand, ViewColumn2Icon } from "@earendil-works/pi-roam/v1/web";
import {
	type SessionPart,
	SessionParts,
	type SideCommandsProps,
	sidePart,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "../i18n/messages.ts";
import { workHubPlugin } from "../plugin.ts";
import { WorkHubSidePaneView } from "./side-pane.tsx";
import { type SidePaneRoute, sidePaneRoute, WorkHubSidePane } from "./side-pane-route.ts";

/** Open Work Hub beside the chat: acts on the chat around the focus. */
export const OpenWorkHubSidePane: Command = {
	id: workHubPlugin.id("open-beside"),
	title: messages.message("openBeside"),
	icon: ViewColumn2Icon,
};

function SidePaneCommands({ open }: SideCommandsProps<SidePaneRoute>) {
	useCommand(OpenWorkHubSidePane, () => open());
	return null;
}

const HUB_BESIDE = sidePart({
	token: WorkHubSidePane,
	title: messages.message("title"),
	icon: ViewColumn2Icon,
	component: WorkHubSidePaneView,
	route: sidePaneRoute,
	placement: "beside",
	opens: "menu",
	tabs: "one",
	commands: SidePaneCommands,
});

/** Offers the pane while the page's person is an owner. Who that is comes from `Me`: no one else asks for the hub. */
export function hubBeside(host: FacetHost<PiRoamPrincipal>, self: FacetSelf): void {
	command(self, OpenWorkHubSidePane);
	contribute(host, workHubPlugin.id("side-part"), (entry) => {
		const parts = entry.writable<readonly SessionPart[]>([]);
		entry.contribute(SessionParts, parts);
		entry.on(entry.get(Me, {}).me, ({ value }) => {
			parts.set(value.kind === "person" && value.owner ? [HUB_BESIDE] : []);
		});
	});
}
