// The hub beside a session's chat, in one narrow column: its head, and the board, the projects or the approvals of the
// session, or of all.

import { Button, ButtonLink, SegmentedControl } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, NotAvailable, OpenInFullIcon, useLinkHref, usePopup } from "@earendil-works/pi-roam/v1/web";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	effectiveScopeOf,
	filterForSidePane,
	fullRouteForSideTab,
	SIDE_PANE_SCOPES,
	SIDE_PANE_TABS,
	type SidePaneScope,
	type SidePaneTab,
	sessionLinksOf,
} from "../domain/side-pane-logic.ts";
import { hubSkin, useAppearance } from "./appearance.tsx";
import { HandoffDrawer } from "./handoff-drawer.tsx";
import { ApprovalCount } from "./hub-chrome.tsx";
import { EmptyHub, HandoffContext, HubContext, hubPath, useHub, useOwnedHub, useTexts } from "./hub-kit.tsx";
import type { SidePaneRoute } from "./side-pane-route.ts";
import { SideBoard, SideProjects, SideRuns } from "./side-pane-views.tsx";
import styles from "./work-hub.module.css";

type PaneProps = Pick<SidePartProps<SidePaneRoute>, "session" | "route">;

/** The pane: only an owner sees anything of the hub. */
export function WorkHubSidePaneView({ session, route }: SidePartProps<SidePaneRoute>) {
	const { me, owner, hold } = useOwnedHub();
	if (me === undefined) return null;
	if (!owner || hold.kind === "unavailable") return <NotAvailable />;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind !== "ready") return null;
	return (
		<HubContext value={hold.held}>
			<Pane route={route} session={session} />
		</HubContext>
	);
}

/** What the pane shows at its address: the session's items where it has some, else all. */
function useShown(session: SessionId, { scope: chosen }: SidePaneRoute) {
	const { projects, tasks, devflows, summary } = useHub();
	const everything = { projects, tasks, devflows };
	const links = sessionLinksOf(everything, session);
	// An address may ask for the session's items when it has none left: then there is only all.
	const scope: SidePaneScope = links.hasLinked ? effectiveScopeOf(chosen, true) : "all";
	const isNarrowed = scope === "session";
	const items = filterForSidePane(everything, links, scope);
	return {
		items,
		scope,
		hasLinked: links.hasLinked,
		isEmpty: projects.length === 0,
		first: isNarrowed ? links.taskIds : undefined,
		/** The one project that shows, if it is one. */
		projectId: isNarrowed && items.projects.length === 1 ? items.projects[0]?.projectId : undefined,
		/** The approvals that wait where the pane doesn't look now. */
		elsewhere: isNarrowed ? summary.pendingApprovalsCount - links.linkedApprovalsCount : 0,
	};
}

function Pane({ session, route }: PaneProps) {
	const [mode] = useAppearance();
	const text = useTexts();
	const intake = usePopup();
	const { tab } = route.value;
	const { items, scope, hasLinked, isEmpty, first, projectId, elsewhere } = useShown(session, route.value);
	const show = (next: Partial<SidePaneRoute>) => route.replace({ ...route.value, ...next });
	const toApprovals = () => show({ tab: "gates" });
	const views = {
		board: () => (
			<SideBoard {...items} first={first} onOpenApprovals={toApprovals} projectId={projectId} session={session} />
		),
		projects: () => <SideProjects projects={items.projects} />,
		gates: () => <SideRuns runs={items.devflows} />,
	};
	return (
		<HandoffContext value={() => intake.onOpenChange(true)}>
			<section
				aria-label={text("title")}
				className={styles.sidePane}
				data-hub-side-pane=""
				data-hub-skin={hubSkin(mode)}
			>
				<div className={styles.sidePaneHead}>
					<Tabs
						fullPath={hubPath(fullRouteForSideTab(tab, projectId))}
						onChoose={(next) => show({ tab: next })}
						tab={tab}
					/>
					{hasLinked ? <ScopeSwitch onChoose={(next) => show({ scope: next })} scope={scope} /> : null}
					<Elsewhere approvals={elsewhere} onShow={() => show({ tab: "gates", scope: "all" })} />
				</div>
				<div className={styles.sidePaneBody} key={`${tab}-${scope}`}>
					{isEmpty ? <EmptyHub /> : views[tab]()}
				</div>
				<HandoffDrawer
					isOpen={intake.open}
					onMade={() => intake.onOpenChange(false)}
					onOpenChange={intake.onOpenChange}
				/>
			</section>
		</HandoffContext>
	);
}

/** The way to the approvals that wait in projects the session has nothing to do with. */
function Elsewhere({ approvals, onShow }: { readonly approvals: number; readonly onShow: () => void }) {
	const text = useTexts();
	if (approvals <= 0) return null;
	return (
		<div className={styles.attentionStrip}>
			<span>{text("otherApprovals", approvals)}</span>
			<Button density="compact" hierarchy="tertiary" onClick={onShow}>
				{text("showAllApprovals")}
			</Button>
		</div>
	);
}

type TabsProps = {
	readonly tab: SidePaneTab;
	readonly onChoose: (tab: SidePaneTab) => void;
	/** Where the full hub shows the same. */
	readonly fullPath: string;
};

function Tabs({ tab, onChoose, fullPath }: TabsProps) {
	const text = useTexts();
	const linkHref = useLinkHref();
	const { pendingApprovalsCount } = useHub().summary;
	return (
		<div className={styles.sidePaneBar}>
			<div className={styles.scrollRow}>
				<SegmentedControl.Root<SidePaneTab>
					aria-label={text("navigation")}
					onValueChange={([next]) => {
						if (next !== undefined) onChoose(next);
					}}
					value={[tab]}
				>
					{SIDE_PANE_TABS.map((name) => (
						<SegmentedControl.Item key={name} value={name}>
							{text(name)}
							{name === "gates" ? <ApprovalCount approvals={pendingApprovalsCount} /> : null}
						</SegmentedControl.Item>
					))}
				</SegmentedControl.Root>
			</div>
			<ButtonLink
				aria-label={text("openFullHub")}
				density="compact"
				hierarchy="tertiary"
				href={linkHref(fullPath)}
				iconStart={<OpenInFullIcon />}
			/>
		</div>
	);
}

type ScopeSwitchProps = { readonly scope: SidePaneScope; readonly onChoose: (scope: SidePaneScope) => void };

function ScopeSwitch({ scope, onChoose }: ScopeSwitchProps) {
	const text = useTexts();
	return (
		<SegmentedControl.Root<SidePaneScope>
			aria-label={text("sideScopeField")}
			onValueChange={([next]) => {
				if (next !== undefined) onChoose(next);
			}}
			value={[scope]}
		>
			{SIDE_PANE_SCOPES.map((name) => (
				<SegmentedControl.Item key={name} value={name}>
					{text("sideScope", name)}
				</SegmentedControl.Item>
			))}
		</SegmentedControl.Root>
	);
}
