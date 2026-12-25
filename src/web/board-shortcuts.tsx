import { IconButton } from "@earendil-works/elanor-react";
import {
	type Command,
	KeyboardIcon,
	Popover,
	useCommand,
	useCommandKeys,
	useMessageText,
	usePopup,
} from "@earendil-works/pi-roam/v1/web";
import { useRef } from "react";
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
import extras from "./board-extras.module.css";
import { useTexts } from "./hub-kit.tsx";

const bindings = [
	NextTask,
	PreviousTask,
	NewTask,
	FocusSearch,
	MoveTaskLeft,
	MoveTaskRight,
	RaisePriority,
	LowerPriority,
	ShowShortcuts,
];

function Binding({ command }: { readonly command: Command }) {
	const text = useTexts();
	const message = useMessageText();
	const keys = useCommandKeys(command);
	return (
		<>
			<dt>{message(command.title).replace(/^Work Hub: /, "")}</dt>
			<dd>
				<kbd>{keys ?? text("keyUnassigned")}</kbd>
			</dd>
		</>
	);
}

function ShortcutList() {
	const text = useTexts();
	return (
		<>
			<dl className={extras.shortcuts}>
				{bindings.map((command) => (
					<Binding command={command} key={command.id} />
				))}
				<dt>{text("keysArrows")}</dt>
				<dd>
					<kbd>← ↑ ↓ →</kbd>
				</dd>
				<dt>{text("keysOpen")}</dt>
				<dd>
					<kbd>Enter</kbd> <kbd>Space</kbd>
				</dd>
				<dt>{text("keysCancel")}</dt>
				<dd>
					<kbd>Escape</kbd>
				</dd>
			</dl>
			<Popover.Description>
				{text("keysMove")} {text("shortcutsNote")}
			</Popover.Description>
		</>
	);
}

export function ShortcutsButton() {
	const text = useTexts();
	const popup = usePopup();
	const trigger = useRef<HTMLButtonElement>(null);
	useCommand(ShowShortcuts, () => popup.onOpenChange(true));
	return (
		<Popover.Root popup={popup} modal="trap-focus">
			<Popover.Trigger
				ref={trigger}
				render={<IconButton aria-label={text("shortcuts")} density="compact" hierarchy="tertiary" />}
			>
				<KeyboardIcon />
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="end" sideOffset={4}>
					<Popover.Popup className={extras.display} finalFocus={trigger} data-hub-shortcuts="">
						<Popover.Title>{text("shortcuts")}</Popover.Title>
						<ShortcutList />
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}
