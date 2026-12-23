// The hub on a session's worker: the agents' tools through the tools thing in effect, each while its switch is on, with
// the kind's own make, config and switch beside them.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { switchedTools, switchesTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { WORK_HUB_SWITCHES, WorkHubToolsKind } from "./contract.ts";
import { workHubPlugin } from "./plugin.ts";
import { TOOLS_DESCRIPTION, TOOLS_INSTRUCTIONS, workHubTools } from "./worker/agent-tools.ts";

export default defineFacet((host, self) => {
	switchesTools(self, WorkHubToolsKind, {
		description: TOOLS_DESCRIPTION,
		instructions: TOOLS_INSTRUCTIONS,
		names: WORK_HUB_SWITCHES,
		seed: "Work Hub",
	});
	// The tools name their session, read from a registry: that takes an object of its own, not the facet's setup.
	contribute(host, workHubPlugin.id("agent"), (part) => {
		switchedTools(part, WorkHubToolsKind, workHubTools(part.registry(WorkerRuntime).value.session));
	});
});
