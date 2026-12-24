// The hub's part of the address: which view it shows. An address it does not know is refused, and Pi Roam then shows
// its own start.

import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import type { DevflowRunId, ProjectId } from "../contract.ts";

export const PROJECT_TABS = ["knowledge", "adr", "tasks", "devflow"] as const;
export type ProjectTab = (typeof PROJECT_TABS)[number];

export type WorkHubRoute =
	/** The start: the board, or with `handoff` the board with the brief intake open over it. */
	| { readonly view: "board"; readonly handoff?: true }
	| { readonly view: "projects" }
	| { readonly view: "project"; readonly projectId: ProjectId; readonly tab: ProjectTab }
	| { readonly view: "devflow"; readonly runId: DevflowRunId | null };

/** Whether a segment may be one of the hub's ids; whether it exists, the hub's data says. */
const isRecordId = <Id extends ProjectId | DevflowRunId>(segment: string): segment is Id =>
	/^[A-Za-z0-9_-]{1,128}$/.test(segment);

function parseProject(projectId: string, tab: string | undefined): WorkHubRoute | undefined {
	if (!isRecordId<ProjectId>(projectId)) return undefined;
	if (tab === undefined) return { view: "project", projectId, tab: "knowledge" };
	const found = PROJECT_TABS.find((name) => name === tab);
	return found === undefined ? undefined : { view: "project", projectId, tab: found };
}

function parseSegments(segments: readonly string[]): WorkHubRoute | undefined {
	const [view, id, tab] = segments;
	switch (view) {
		case undefined:
			return { view: "board" };
		case "handoff":
			return { view: "board", handoff: true };
		case "projects":
			return id === undefined ? { view } : parseProject(id, tab);
		case "devflow":
			if (id === undefined) return { view, runId: null };
			return isRecordId<DevflowRunId>(id) ? { view, runId: id } : undefined;
		default:
			return undefined;
	}
}

export const workHubRoute: RouteShape<WorkHubRoute> = {
	parse: (segments) => {
		const value = parseSegments(segments);
		// Each place has one address, so an address with more in it, or another spelling of a place, is none.
		if (value === undefined || workHubRoute.format(value).length !== segments.length) return undefined;
		return { value, inner: [] };
	},
	format: (route) => {
		switch (route.view) {
			case "board":
				return route.handoff === true ? ["handoff"] : [];
			case "projects":
				return ["projects"];
			case "project":
				return ["projects", route.projectId, ...(route.tab === "knowledge" ? [] : [route.tab])];
			case "devflow":
				return ["devflow", ...(route.runId === null ? [] : [route.runId])];
		}
	},
};
