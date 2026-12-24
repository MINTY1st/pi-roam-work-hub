import { Button } from "@earendil-works/elanor-react";
import { oneOf } from "@earendil-works/pi-roam/v1";
import { type Command, plugin, useCommand, useMe, usePageSlot, ViewColumn2Icon } from "@earendil-works/pi-roam/v1/web";
import type { AnswerFootProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useLayoutEffect } from "react";
import { messages } from "../i18n/messages.ts";
import { workHubPlugin } from "../plugin.ts";
import skin from "./appearance.module.css";
import { SwitchChatWidth } from "./board-commands.ts";
import { CHAT_WIDTHS, useChatWidth } from "./board-prefs.ts";
import { useTexts } from "./hub-kit.tsx";
import styles from "./work-hub.module.css";

export const APPEARANCE_MODES = ["all", "hub", "off"] as const;
export type AppearanceMode = (typeof APPEARANCE_MODES)[number];
export function nextMode(mode: AppearanceMode): AppearanceMode {
	return APPEARANCE_MODES[APPEARANCE_MODES.indexOf(mode) + 1] ?? "all";
}
export function hubSkin(mode: AppearanceMode) {
	return mode === "off" ? undefined : mode;
}

const Appearance = plugin("minty.work-hub").pageSlot<AppearanceMode>("appearance", {
	initial: "all",
	stored: { version: 1, schema: oneOf(...APPEARANCE_MODES) },
});

function useOwner() {
	const person = useMe();
	return person?.kind === "person" && person.owner;
}

export function useAppearance(): readonly [AppearanceMode, (mode: AppearanceMode) => void] {
	const owner = useOwner();
	const [mode, choose] = usePageSlot(Appearance);
	return [owner ? mode : "off", choose];
}

/** Independent of the hub connection: reconnecting must not flash the standard theme. */
export function AppearanceHold() {
	return useOwner() ? <AppliedAppearance /> : null;
}

function AppliedAppearance() {
	const [mode, choose] = useAppearance();
	const [width, chooseWidth] = useChatWidth();
	const nextWidth = CHAT_WIDTHS[CHAT_WIDTHS.indexOf(width) + 1] ?? "standard";
	useCommand(SwitchChatWidth, mode === "all" ? () => chooseWidth(nextWidth) : undefined);
	useCommand(SwitchAppearance, () => choose(nextMode(mode)));
	useLayoutEffect(() => {
		if (mode !== "all") return;
		const root = document.documentElement;
		const classes = [skin.full];
		if (width === "wide") classes.push(skin.chatWide);
		if (width === "full") classes.push(skin.chatFull);
		root.classList.add(...classes);
		return () => root.classList.remove(...classes);
	}, [mode, width]);
	return null;
}

const labels = { all: "appearanceAll", hub: "appearanceHub", off: "appearanceOff" } as const;

export function AppearanceSwitch() {
	const owner = useOwner();
	const [mode, choose] = useAppearance();
	const text = useTexts();
	if (!owner) return null;
	return (
		<>
			<fieldset className={styles.appearance} aria-label={text("appearance")} data-hub-appearance={mode}>
				<span>{text("appearance")}</span>
				<div className={styles.appearanceOptions}>
					{APPEARANCE_MODES.map((option) => (
						<Button
							key={option}
							density="compact"
							hierarchy={option === mode ? "secondary" : "tertiary"}
							aria-pressed={option === mode}
							data-hub-appearance-option={option}
							onClick={() => choose(option)}
						>
							{text(labels[option])}
						</Button>
					))}
				</div>
				<span className={styles.appearanceNote}>{text("appearanceNote")}</span>
			</fieldset>
			{mode === "all" ? <ChatWidthSwitch /> : null}
		</>
	);
}

const widthLabels = { standard: "chatWidthStandard", wide: "chatWidthWide", full: "chatWidthFull" } as const;

function ChatWidthSwitch() {
	const [width, choose] = useChatWidth();
	const text = useTexts();
	return (
		<fieldset className={styles.appearance} aria-label={text("chatWidth")} data-hub-chat-width={width}>
			<span>{text("chatWidth")}</span>
			<div className={styles.appearanceOptions}>
				{CHAT_WIDTHS.map((option) => (
					<Button
						key={option}
						density="compact"
						hierarchy={option === width ? "secondary" : "tertiary"}
						aria-pressed={option === width}
						data-hub-chat-width-option={option}
						aria-label={`${text("chatWidth")}: ${text(widthLabels[option])}`}
						onClick={() => choose(option)}
					>
						{text(widthLabels[option])}
					</Button>
				))}
			</div>
		</fieldset>
	);
}

export const SwitchAppearance: Command = {
	id: workHubPlugin.id("appearance"),
	title: messages.message("switchAppearance"),
	icon: ViewColumn2Icon,
};

/** Keep Pi's nodes: their handlers preserve the composer's selection and keyboard focus. */
export function SkinAnswerFoot(props: AnswerFootProps) {
	const [mode] = useAppearance();
	const { BuiltIn } = props;
	if (mode !== "all" || globalThis.CSS?.supports?.("color", "light-dark(black, white)") === false)
		return <BuiltIn {...props} />;
	return (
		<div className={skin.answerFoot} data-arrived={props.arrived ? "" : undefined} data-transcript-answer-foot="">
			{props.timeNode}
			<div className={skin.answerActions}>
				{props.copy}
				{props.quoteButton}
			</div>
		</div>
	);
}
