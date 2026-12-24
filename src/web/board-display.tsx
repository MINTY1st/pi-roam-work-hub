// How the board shows its tasks, chosen in its toolbar.

import { SegmentedControl } from "@earendil-works/elanor-react";

import type { BoardLayout } from "../domain/board-display.ts";
import { useTexts } from "./hub-kit.tsx";

type ViewSwitchProps = { readonly view: BoardLayout; readonly onChange: (view: BoardLayout) => void };

/** Cards in columns, or a list. */
export function ViewSwitch({ view, onChange }: ViewSwitchProps) {
	const text = useTexts();
	return (
		<SegmentedControl.Root<BoardLayout>
			aria-label={text("viewField")}
			data-hub-view={view}
			onValueChange={([next]) => {
				if (next !== undefined) onChange(next);
			}}
			value={[view]}
		>
			<SegmentedControl.Item value="board">{text("viewBoard")}</SegmentedControl.Item>
			<SegmentedControl.Item value="list">{text("viewList")}</SegmentedControl.Item>
		</SegmentedControl.Root>
	);
}
