// The brief intake over any of the hub's views: the way in for work that no agent brought.

import { DetailDrawer, DetailHead } from "./detail-drawer.tsx";
import { HandoffForm } from "./handoff-view.tsx";
import { useTexts } from "./hub-kit.tsx";

type HandoffDrawerProps = {
	readonly isOpen: boolean;
	readonly onOpenChange: (isOpen: boolean) => void;
	/** Called once a brief made its project, before the page goes to it. */
	readonly onMade: () => void;
};

export function HandoffDrawer({ isOpen, onOpenChange, onMade }: HandoffDrawerProps) {
	const text = useTexts();
	return (
		<DetailDrawer detail={{ isOpen, onOpenChange }} kind="handoff">
			<DetailHead title={text("handoff")} />
			<HandoffForm onMade={onMade} />
		</DetailDrawer>
	);
}
