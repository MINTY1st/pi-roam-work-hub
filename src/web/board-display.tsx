import { SegmentedControl } from "@earendil-works/elanor-react";
import { type BoardDisplay, type BoardLayout, shownColumns } from "../domain/board-display.ts";
import type { Task, TaskColumn } from "../own.ts";
import { useTexts } from "./hub-kit.tsx";

type ViewProps = { readonly view: BoardLayout; readonly onChange: (view: BoardLayout) => void };

export function ViewSwitch({ view, onChange }: ViewProps) {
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

type DisplayProps = { readonly display: BoardDisplay; readonly onChange: (display: BoardDisplay) => void };
export function DisplayMenu(_props: DisplayProps) {
	return null;
}

export function useVisibleColumns(columns: readonly TaskColumn[], tasks: readonly Task[], display: BoardDisplay) {
	return shownColumns(columns, tasks, display.hidesEmptyColumns, false);
}
