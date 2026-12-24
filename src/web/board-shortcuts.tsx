// The board's keys as they are now, behind a button and a key of their own.

import { Heading, IconButton, KeyboardKey } from "@earendil-works/elanor-react";
import {
	type Command,
	KeyboardIcon,
	Popover,
	useCommand,
	useCommandKeys,
	usePopup,
} from "@earendil-works/pi-roam/v1/web";
import { Fragment, type ReactNode, useRef } from "react";
import { hubSkin, useAppearance } from "./appearance.tsx";
import {
	FocusSearch,
	LowerPriority,
	MoveTaskLeft,
	MoveTaskRight,
	NewTask,
	NextTask,
	PreviousTask,
	RaisePriority,
	ShowShortcuts,
} from "./board-commands.ts";
import styles from "./board-extras.module.css";
import { useTexts } from "./hub-kit.tsx";

/** The keys of the board's own elements, which no one can change. */
const FIXED = { around: ["↑", "↓", "←", "→"], open: ["Enter", "Space"], close: ["Esc"] } as const;

function ShortcutList() {
	const text = useTexts();
	return (
		<>
			<Heading level={2} size={6}>
				{text("shortcuts")}
			</Heading>
			<dl className={styles.shortcuts}>
				<Shortcut name={text("shortcutStep")}>
					<CommandKeys commands={[NextTask, PreviousTask]} />
				</Shortcut>
				<Shortcut name={text("shortcutAround")}>
					<Keys keys={FIXED.around} />
				</Shortcut>
				<Shortcut name={text("shortcutOpen")}>
					<Keys keys={FIXED.open} />
				</Shortcut>
				<Shortcut name={text("shortcutClose")}>
					<Keys keys={FIXED.close} />
				</Shortcut>
				<Shortcut name={text("newTask")}>
					<CommandKeys commands={[NewTask]} />
				</Shortcut>
				<Shortcut name={text("search")}>
					<CommandKeys commands={[FocusSearch]} />
				</Shortcut>
				<Shortcut name={text("shortcutColumn")}>
					<CommandKeys commands={[MoveTaskLeft, MoveTaskRight]} />
				</Shortcut>
				<Shortcut name={text("shortcutPriority")}>
					<CommandKeys commands={[RaisePriority, LowerPriority]} />
				</Shortcut>
				<Shortcut name={text("shortcutList")}>
					<CommandKeys commands={[ShowShortcuts]} />
				</Shortcut>
			</dl>
			<p className={styles.note}>{text("shortcutsNote")}</p>
		</>
	);
}

function Shortcut({ name, children }: { readonly name: string; readonly children: ReactNode }) {
	return (
		<div>
			<dt>{name}</dt>
			<dd>{children}</dd>
		</div>
	);
}

function Keys({ keys }: { readonly keys: readonly string[] }) {
	return keys.map((key, at) => (
		<Fragment key={key}>
			{at === 0 ? null : " / "}
			<KeyboardKey>{key}</KeyboardKey>
		</Fragment>
	));
}

/** The keys that the commands have now, which are the owner's to change. */
function CommandKeys({ commands }: { readonly commands: readonly Command[] }) {
	return commands.map((command, at) => (
		<Fragment key={command.id}>
			{at === 0 ? null : " / "}
			<CommandKey command={command} />
		</Fragment>
	));
}

function CommandKey({ command }: { readonly command: Command }) {
	const text = useTexts();
	const keys = useCommandKeys(command);
	return keys === null ? <span>{text("shortcutUnset")}</span> : <KeyboardKey>{keys}</KeyboardKey>;
}

export function ShortcutsButton() {
	const text = useTexts();
	const [mode] = useAppearance();
	const popup = usePopup();
	const button = useRef<HTMLButtonElement>(null);
	useCommand(ShowShortcuts, () => popup.onOpenChange(true));
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger
				ref={button}
				render={
					<IconButton aria-label={text("shortcuts")} density="compact">
						<KeyboardIcon />
					</IconButton>
				}
			/>
			<Popover.Portal>
				<Popover.Positioner align="end" anchor={button} sideOffset={4}>
					<Popover.Popup
						aria-label={text("shortcuts")}
						className={styles.popup}
						data-hub-shortcuts=""
						data-hub-skin={hubSkin(mode)}
						finalFocus={button}
					>
						<ShortcutList />
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}
