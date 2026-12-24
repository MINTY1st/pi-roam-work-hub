import { Button } from "@earendil-works/elanor-react";
import { oneOf } from "@earendil-works/pi-roam/v1";
import { type Command, plugin, useCommand, useMe, usePageSlot, ViewColumn2Icon } from "@earendil-works/pi-roam/v1/web";
import type { AnswerFootProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useLayoutEffect } from "react";
import { messages } from "../i18n/messages.ts";
import { workHubPlugin } from "../plugin.ts";
import skin from "./appearance.module.css";
import extras from "./board-extras.module.css";
import { CHAT_WIDTHS, type ChatWidth, ChatWidthSlot } from "./board-prefs.ts";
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

const WIDTH_CLASSES: Readonly<Record<ChatWidth, readonly string[]>> = {
	standard: [],
	wide: [skin.chatWide],
	full: [skin.chatFull],
};

/** Mounted for an owner only. A chat's width counts only while the whole of Pi Roam is skinned. */
function AppliedAppearance() {
	const [mode, choose] = useAppearance();
	const [width, widen] = usePageSlot(ChatWidthSlot);
	const nextWidth = CHAT_WIDTHS[CHAT_WIDTHS.indexOf(width) + 1] ?? "standard";
	useCommand(SwitchAppearance, () => choose(nextMode(mode)));
	useCommand(SwitchChatWidth, mode === "all" ? () => widen(nextWidth) : undefined);
	useLayoutEffect(() => {
		if (mode !== "all") return;
		const root = document.documentElement;
		const classes = [skin.full, ...WIDTH_CLASSES[width]];
		root.classList.add(...classes);
		return () => root.classList.remove(...classes);
	}, [mode, width]);
	return null;
}

const labels = { all: "appearanceAll", hub: "appearanceHub", off: "appearanceOff" } as const;
const widthLabels = { standard: "chatWidthStandard", wide: "chatWidthWide", full: "chatWidthFull" } as const;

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
						<OptionButton
							key={option}
							data-hub-appearance-option={option}
							isChosen={option === mode}
							onChoose={() => choose(option)}
						>
							{text(labels[option])}
						</OptionButton>
					))}
				</div>
				<span className={styles.appearanceNote}>{text("appearanceNote")}</span>
			</fieldset>
			{mode === "all" ? <ChatWidthSwitch /> : null}
		</>
	);
}

function ChatWidthSwitch() {
	const [width, widen] = usePageSlot(ChatWidthSlot);
	const text = useTexts();
	return (
		<fieldset className={extras.chatWidth} aria-label={text("chatWidth")} data-hub-chat-width={width}>
			<span>{text("chatWidth")}</span>
			<div className={styles.appearanceOptions}>
				{CHAT_WIDTHS.map((option) => (
					<OptionButton
						key={option}
						data-hub-chat-width-option={option}
						isChosen={option === width}
						onChoose={() => widen(option)}
					>
						{text(widthLabels[option])}
					</OptionButton>
				))}
			</div>
		</fieldset>
	);
}

type OptionButtonProps = {
	readonly isChosen: boolean;
	readonly onChoose: () => void;
	readonly children: string;
	readonly "data-hub-appearance-option"?: AppearanceMode;
	readonly "data-hub-chat-width-option"?: ChatWidth;
};

function OptionButton({ isChosen, onChoose, ...rest }: OptionButtonProps) {
	return (
		<Button
			{...rest}
			density="compact"
			hierarchy={isChosen ? "secondary" : "tertiary"}
			aria-pressed={isChosen}
			onClick={onChoose}
		/>
	);
}

export const SwitchAppearance: Command = {
	id: workHubPlugin.id("appearance"),
	title: messages.message("switchAppearance"),
	icon: ViewColumn2Icon,
};

export const SwitchChatWidth: Command = {
	id: workHubPlugin.id("chat-width"),
	title: messages.message("switchChatWidth"),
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
