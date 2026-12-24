import { Button, SegmentedControl } from "@earendil-works/elanor-react";
import { Popover, usePopup } from "@earendil-works/pi-roam/v1/web";
import { useContext } from "react";
import {
	type BoardDisplay,
	type BoardLayout,
	shownColumns,
	TASK_SORTS,
	type TaskSort,
} from "../domain/board-display.ts";
import type { Task, TaskColumn } from "../own.ts";
import extras from "./board-extras.module.css";
import { BoardMovesContext } from "./board-moves.tsx";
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

function SortSwitch({ display, onChange }: DisplayProps) {
	const text = useTexts();
	return (
		<SegmentedControl.Root<TaskSort>
			aria-label={text("sortField")}
			onValueChange={([sort]) => {
				if (sort !== undefined) onChange({ ...display, sort });
			}}
			value={[display.sort]}
		>
			{TASK_SORTS.map((sort) => (
				<SegmentedControl.Item key={sort} value={sort}>
					{text("sort", sort)}
				</SegmentedControl.Item>
			))}
		</SegmentedControl.Root>
	);
}

export function DisplayMenu(props: DisplayProps) {
	const text = useTexts();
	const popup = usePopup();
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger render={<Button aria-haspopup="dialog" density="compact" hierarchy="tertiary" />}>
				{text("display")}
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="end" sideOffset={4}>
					<Popover.Popup aria-label={text("display")} className={extras.display}>
						<SortSwitch {...props} />
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

export function useVisibleColumns(columns: readonly TaskColumn[], tasks: readonly Task[], display: BoardDisplay) {
	const { dragging } = useContext(BoardMovesContext);
	return shownColumns(columns, tasks, display.hidesEmptyColumns, dragging !== null);
}
