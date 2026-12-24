// Keeps the Markdown mirror up to date with the store, when `PI_ROAM_WORK_HUB_MIRROR_ROOT` names where. It follows the
// snapshot apart from every write of the hub: what fails here is logged, and nothing waits for it.

import { type PiRoamPrincipal, reportError, type StoreSelf, sleep, type Watchable } from "@earendil-works/pi-roam/v1";
import { renderMirrorBundle } from "../domain/mirror-markdown.ts";
import type { WorkHubSnapshot } from "../own.ts";
import { syncMirrorDirectory } from "./mirror-writer.ts";

/** Changes that come together are written once. */
const PAUSE_MS = 200;

export function keepMirror(self: StoreSelf<PiRoamPrincipal>, snapshot: Watchable<WorkHubSnapshot>): void {
	const root = process.env.PI_ROAM_WORK_HUB_MIRROR_ROOT;
	if (root === undefined || root.trim() === "") return;
	self.on(snapshot, async (_change, context) => {
		await sleep(PAUSE_MS, context);
		try {
			await syncMirrorDirectory(root, renderMirrorBundle(snapshot.value));
		} catch (error) {
			reportError("work-hub: the Markdown mirror was not written", error, context);
		}
	});
}
