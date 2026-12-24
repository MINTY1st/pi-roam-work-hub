// The pane beside a chat: its token, and its part of the address.

import { plugin, type RouteShape } from "@earendil-works/pi-roam/v1/web";
import { SIDE_PANE_SCOPES, SIDE_PANE_TABS, type SidePaneScope, type SidePaneTab } from "../domain/side-pane-logic.ts";

export type SidePaneRoute = {
	readonly tab: SidePaneTab;
	/** What was chosen; without it the session's items show where it has some, else all. */
	readonly scope?: SidePaneScope;
};

export const WorkHubSidePane = plugin("minty.work-hub").sidePart<SidePaneRoute>("side-pane");

function parseSegments([first, second]: readonly string[]): SidePaneRoute | undefined {
	const tab = first === undefined ? "board" : SIDE_PANE_TABS.find((name) => name === first);
	if (tab === undefined || second === undefined) return tab && { tab };
	const scope = SIDE_PANE_SCOPES.find((name) => name === second);
	return scope && { tab, scope };
}

export const sidePaneRoute: RouteShape<SidePaneRoute> = {
	parse: (segments) => {
		const value = parseSegments(segments);
		// Each view has one address, so an address with more in it, or another spelling of a view, is none.
		if (value === undefined || sidePaneRoute.format(value).length !== segments.length) return undefined;
		return { value, inner: [] };
	},
	format: ({ tab, scope }) => {
		if (scope !== undefined) return [tab, scope];
		return tab === "board" ? [] : [tab];
	},
};
