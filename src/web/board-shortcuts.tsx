// The board's keys as they are now, behind a button and a key of their own.

import { IconButton, Text } from "@earendil-works/elanor-react";
import { KeyboardIcon, Popover, useCommand, usePopup } from "@earendil-works/pi-roam/v1/web";
import { useRef } from "react";
import { hubSkin, useAppearance } from "./appearance.tsx";
import { ShowShortcuts } from "./board-commands.ts";
import styles from "./board-extras.module.css";
import { useTexts } from "./hub-kit.tsx";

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
						<Text>{text("shortcuts")}</Text>
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}
