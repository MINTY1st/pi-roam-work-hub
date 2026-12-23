// The server command `work-hub-status` (`ServerCommands`): how far the project of one brief is, for the owner's own
// scripts. Every process of the owner's OS user may run it, so it answers what `statusOf` lets out and writes nothing.

import { contribute, type FacetHost, type PiRoamPrincipal, until } from "@earendil-works/pi-roam/v1";
import { ServerCommands } from "@earendil-works/pi-roam/v1/server";
import { checkedStatusArgs, statusOf } from "../domain/brief-status.ts";
import { workHubPlugin } from "../plugin.ts";
import { WorkHubStore } from "./store.ts";

/** Contributes the command `work-hub-status` on `host`. */
export function serveStatusCommand(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, workHubPlugin.id("status-command"), (self) => {
		const store = self.get(WorkHubStore, {});
		self.contribute(ServerCommands, {
			name: "work-hub-status",
			run: async (context, given) => {
				const asked = checkedStatusArgs(given);
				// A store that still loads holds no projects yet, which is not the same as having none.
				await until(store.state, ({ kind }) => kind !== "loading", context);
				return statusOf(store.snapshot.value, asked);
			},
		});
	});
}
