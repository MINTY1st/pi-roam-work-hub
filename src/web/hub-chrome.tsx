// The ways into the hub: the title bar's entry, the coding rail's, and commands. The owner's only: anyone else's
// page never asks for the hub.

import { ButtonLink, Chip } from "@earendil-works/elanor-react";
import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import {
	type Command,
	command,
	DescriptionIcon,
	navigate,
	useCommand,
	useLinkHref,
	useNarrowViewport,
	ViewColumn2Icon,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { messages } from "../i18n/messages.ts";
import { workHubPlugin } from "../plugin.ts";
import { SwitchAppearance, SwitchChatWidth } from "./appearance.tsx";
import { boardCommands } from "./board-commands.ts";
import { hubPath, useOwnedHub, useTexts } from "./hub-kit.tsx";
import { InboxRequestSettler } from "./inbox-request-form.tsx";
import styles from "./work-hub.module.css";

/** Work Hub: opens the hub's board. */
export const OpenWorkHub: Command = {
	id: workHubPlugin.id("open"),
	title: messages.message("title"),
	icon: ViewColumn2Icon,
};

/** Hand off a project: opens the brief intake over the board. */
export const OpenHandoff: Command = {
	id: workHubPlugin.id("handoff"),
	title: messages.message("openHandoff"),
	icon: DescriptionIcon,
};

export function hubCommands(self: FacetSelf): void {
	command(self, OpenWorkHub);
	command(self, OpenHandoff);
	command(self, SwitchAppearance);
	command(self, SwitchChatWidth);
	boardCommands(self);
}

/** The approvals waiting for the owner, or undefined where there is no hub to enter. */
function useApprovals(): number | undefined {
	const { hold } = useOwnedHub();
	return hold.kind === "ready" ? hold.held.data.snapshot.summary.pendingApprovalsCount : undefined;
}

/** On every page of an owner: the title bar's entry, the commands, and what closes the inbox's requests that are over. */
export function WorkHubPageHold() {
	const approvals = useApprovals();
	if (approvals === undefined) return null;
	return (
		<>
			<CommandHandlers />
			<InboxRequestSettler />
			<TitleBarItem id="minty.work-hub.entry">
				<TitleBarEntry approvals={approvals} />
			</TitleBarItem>
		</>
	);
}

function CommandHandlers() {
	useCommand(OpenWorkHub, () => navigate(hubPath({ view: "board" })));
	useCommand(OpenHandoff, () => navigate(hubPath({ view: "board", handoff: true })));
	return null;
}

/** How many approvals wait; nothing for none. */
export function ApprovalCount({ approvals }: { readonly approvals: number }) {
	const text = useTexts();
	if (approvals === 0) return null;
	return (
		<Chip.Root data-hub-approvals={approvals} density="compact" semantic="warning" variant="soft">
			<Chip.Label>{text("count", approvals)}</Chip.Label>
		</Chip.Root>
	);
}

function TitleBarEntry({ approvals }: { readonly approvals: number }) {
	const text = useTexts();
	const linkHref = useLinkHref();
	const narrow = useNarrowViewport();
	return (
		<ButtonLink
			aria-label={text("entry", approvals)}
			density="compact"
			hierarchy="tertiary"
			href={linkHref(hubPath({ view: "board" }))}
			iconStart={<ViewColumn2Icon />}
		>
			{narrow ? null : text("title")}
			<ApprovalCount approvals={approvals} />
		</ButtonLink>
	);
}

/** The coding rail's entry, beside its Search. */
export function RailEntry() {
	const text = useTexts();
	const linkHref = useLinkHref();
	const approvals = useApprovals();
	if (approvals === undefined) return null;
	return (
		<ButtonLink
			aria-label={text("entry", approvals)}
			className={styles.railEntry}
			hierarchy="tertiary"
			href={linkHref(hubPath({ view: "board" }))}
			iconStart={<ViewColumn2Icon />}
		>
			{text("title")}
			<ApprovalCount approvals={approvals} />
		</ButtonLink>
	);
}
