// The hub's app: who may see it, its navigation, and the view its address names.

import {
	type AppProps,
	ErrorLine,
	NotAvailable,
	navigate,
	useLinks,
	ViewColumn2Icon,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarTitle } from "@earendil-works/pi-roam/v1/web/chrome";
import { useEffect } from "react";
import { BoardView } from "./board-view.tsx";
import { DevflowView } from "./devflow-view.tsx";
import { HandoffView } from "./handoff-view.tsx";
import { useOwnedHub } from "./hub-chrome.tsx";
import { BackToChat, Choice, HubContext, HubLink, hubPath, useHub, useTexts } from "./hub-kit.tsx";
import { Overview } from "./overview.tsx";
import { ProjectsView, ProjectView } from "./projects-view.tsx";
import styles from "./work-hub.module.css";
import type { WorkHubRoute } from "./work-hub-route.ts";

/** The app: a target focused in it goes to its own app, and only an owner sees anything of the hub. */
export function WorkHubAppView({ route, focus }: AppProps<WorkHubRoute>) {
	const links = useLinks();
	const { me, owner, hold } = useOwnedHub();
	useEffect(() => {
		if (focus !== null) links.replace(focus, { kind: "default" });
	}, [focus, links]);
	if (focus !== null || me === undefined) return null;
	if (!owner || hold.kind === "unavailable") return <NotAvailable />;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind !== "ready") return null;
	return (
		<HubContext value={hold.held}>
			<Shell route={route.value} />
		</HubContext>
	);
}

function Shell({ route }: { readonly route: WorkHubRoute }) {
	const text = useTexts();
	return (
		<div className={styles.app}>
			<TitleBarTitle icon={<ViewColumn2Icon />} title={text("title")} />
			<Navigation route={route} />
			<main className={styles.content}>
				<Shown route={route} />
			</main>
		</div>
	);
}

function Navigation({ route }: { readonly route: WorkHubRoute }) {
	const text = useTexts();
	const { projects } = useHub();
	const { view } = route;
	const jumps = projects.filter(({ status }) => status !== "archived");
	return (
		<nav aria-label={text("navigation")} className={styles.navigation}>
			<BackToChat />
			<div className={styles.views}>
				<HubLink current={view === "overview"} route={{ view: "overview" }}>
					{text("overview")}
				</HubLink>
				<HubLink current={view === "board" || view === "timeline"} route={{ view: "board" }}>
					{text("boardAndTimeline")}
				</HubLink>
				<HubLink current={view === "projects" || view === "project"} route={{ view: "projects" }}>
					{text("projects")}
				</HubLink>
				<HubLink current={view === "devflow"} route={{ view: "devflow", runId: null }}>
					{text("gates")}
				</HubLink>
				<HubLink current={view === "handoff"} route={{ view: "handoff" }}>
					{text("handoff")}
				</HubLink>
				{jumps.length === 0 ? null : (
					<Choice
						label={text("jumpTo")}
						onPick={(projectId) => {
							const project = jumps.find((jump) => jump.projectId === projectId);
							if (project !== undefined)
								navigate(hubPath({ view: "project", projectId: project.projectId, tab: "knowledge" }));
						}}
						options={jumps.map(({ projectId, title }) => ({ value: projectId as string, label: title }))}
						placeholder={text("jumpTo")}
						quiet
						value={route.view === "project" ? route.projectId : null}
					/>
				)}
			</div>
		</nav>
	);
}

/** The view an address names. Its key keeps a form's draft from one project or run out of another's. */
function Shown({ route }: { readonly route: WorkHubRoute }) {
	switch (route.view) {
		case "overview":
			return <Overview />;
		case "board":
		case "timeline":
			return <BoardView mode={route.view} />;
		case "projects":
			return <ProjectsView />;
		case "project":
			return <ProjectView key={route.projectId} projectId={route.projectId} tab={route.tab} />;
		case "devflow":
			return <DevflowView key={route.runId} runId={route.runId} />;
		case "handoff":
			return <HandoffView />;
	}
}
