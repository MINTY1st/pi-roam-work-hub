// The hub beside a session's chat: its board, projects and approvals in one narrow column.

import { ErrorLine, NotAvailable } from "@earendil-works/pi-roam/v1/web";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useOwnedHub } from "./hub-chrome.tsx";
import { HubContext, useTexts } from "./hub-kit.tsx";
import type { SidePaneRoute } from "./side-pane-route.ts";

/** The pane: only an owner sees anything of the hub. */
export function WorkHubSidePaneView(_pane: SidePartProps<SidePaneRoute>) {
	const { me, owner, hold } = useOwnedHub();
	if (me === undefined) return null;
	if (!owner || hold.kind === "unavailable") return <NotAvailable />;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind !== "ready") return null;
	return (
		<HubContext value={hold.held}>
			<Pane />
		</HubContext>
	);
}

function Pane() {
	const text = useTexts();
	return <section aria-label={text("title")} data-hub-side-pane="" />;
}
