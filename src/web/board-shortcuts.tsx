import { IconButton } from "@earendil-works/elanor-react";
import { KeyboardIcon, Popover, useCommand, usePopup } from "@earendil-works/pi-roam/v1/web";
import { useRef } from "react";
import { ShowShortcuts } from "./board-commands.ts";
import extras from "./board-extras.module.css";
import { useTexts } from "./hub-kit.tsx";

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
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}
