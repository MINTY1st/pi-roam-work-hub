// The work hub on the page: its app, the ways into it, the agents' tools in Settings and their cards.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	appView,
	CheckRow,
	Components,
	componentOf,
	pageHold,
	requestForm,
	ViewColumn2Icon,
} from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { AnswerFoot, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	HANDOFF_TOOL,
	MANAGE_TASKS_TOOL,
	READ_TOOL,
	UPDATE_DEVFLOW_TOOL,
	WORK_HUB_SWITCHES,
	WorkHubApp,
	WorkHubToolsKind,
	WRITE_DIAGRAM_TOOL,
	WRITE_KNOWLEDGE_TOOL,
} from "./contract.ts";
import { messages } from "./i18n/messages.ts";
import { GateApprovalRequest } from "./own.ts";
import { workHubPlugin } from "./plugin.ts";
import { AppearanceHold, SkinAnswerFoot } from "./web/appearance.tsx";
import { hubCommands, RailEntry, WorkHubPageHold } from "./web/hub-chrome.tsx";
import { GateApprovalDescription, GateApprovalForm } from "./web/inbox-request-form.tsx";
import { RailRuns } from "./web/rail-runs.tsx";
import { hubBeside } from "./web/side-pane-entry.tsx";
import { WorkHubAppView } from "./web/work-hub-app.tsx";
import { workHubRoute } from "./web/work-hub-route.ts";

/** Each tool's words in a transcript: done, and while it runs. */
const CARDS = [
	[READ_TOOL, "didRead", "doesRead"],
	[WRITE_KNOWLEDGE_TOOL, "didKnowledge", "doesKnowledge"],
	[WRITE_DIAGRAM_TOOL, "didDiagram", "doesDiagram"],
	[MANAGE_TASKS_TOOL, "didTasks", "doesTasks"],
	[UPDATE_DEVFLOW_TOOL, "didDevflow", "doesDevflow"],
	[HANDOFF_TOOL, "didHandoff", "doesHandoff"],
] as const;

export default defineFacet((host, self) => {
	self.contribute(Translations, messages.translations);
	appView(self, {
		id: WorkHubApp,
		title: messages.message("title"),
		icon: ViewColumn2Icon,
		listed: false,
		route: workHubRoute,
		component: WorkHubAppView,
	});
	pageHold(self, WorkHubPageHold);
	pageHold(self, AppearanceHold);
	self.contribute(Components, [componentOf(AnswerFoot, SkinAnswerFoot, { replaces: true })]);
	hubCommands(self);
	hubBeside(host, self);
	requestForm(self, GateApprovalRequest, GateApprovalForm, {
		icon: ViewColumn2Icon,
		title: messages.message("inboxGateTitle"),
		description: GateApprovalDescription,
		// The inbox reads its requests again whenever any of them changes: a note being written outlives that.
		keepDraft: true,
	});
	self.contribute(CodingRailSections, [
		{ slot: "header", part: workHubPlugin.id("rail-entry"), order: 20, component: RailEntry },
		// Between Pinned (10) and the places (50). A title would show without any run.
		{ slot: "body", part: workHubPlugin.id("rail-runs"), order: 30, component: RailRuns },
	]);
	switchesPage(self, WorkHubToolsKind, {
		makeRow: CheckRow,
		title: messages.message("toolsTitle"),
		icon: ViewColumn2Icon,
		switches: WORK_HUB_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			read: { label: messages.message("toolRead") },
			write_knowledge: { label: messages.message("toolKnowledge") },
			write_diagram: { label: messages.message("toolDiagram") },
			manage_tasks: { label: messages.message("toolTasks") },
			update_devflow: { label: messages.message("toolDevflow") },
			handoff: { label: messages.message("toolHandoff") },
		},
	});
	for (const [tool, did, does] of CARDS) {
		toolCard(self, tool, {
			describe: () => ({ kind: "tool", verb: messages.message(did) }),
			running: () => ({ kind: "tool", verb: messages.message(does) }),
		});
	}
});
