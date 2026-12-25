import { Button, SegmentedControl, Switch } from "@earendil-works/elanor-react";
import { Popover, usePopup } from "@earendil-works/pi-roam/v1/web";
import { useContext, useId } from "react";
import {
	type BoardDisplay,
	type BoardLayout,
	DEFAULT_DISPLAY,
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

const switches = [
	["showsPriority", "showPriority"],
	["showsDue", "showDue"],
	["showsTags", "showTags"],
	["hidesEmptyColumns", "hideEmptyColumns"],
] as const;

function DisplaySwitches({ display, onChange }: DisplayProps) {
	const text = useTexts();
	const id = useId();
	return switches.map(([field, label]) => (
		<label key={field} htmlFor={id + field}>
			{text(label)}
			<Switch.Root
				aria-label={text(label)}
				checked={display[field]}
				id={id + field}
				onCheckedChange={(checked) => onChange({ ...display, [field]: checked })}
			>
				<Switch.Thumb />
			</Switch.Root>
		</label>
	));
}

export function DisplayMenu(props: DisplayProps) {
	const text = useTexts();
	const popup = usePopup();
	const { display, onChange } = props;
	const changed =
		display.sort !== DEFAULT_DISPLAY.sort || switches.some(([field]) => display[field] !== DEFAULT_DISPLAY[field]);
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger
				render={
					<Button
						aria-label={text(changed ? "displayChanged" : "display")}
						data-hub-display=""
						aria-haspopup="dialog"
						density="compact"
						hierarchy="tertiary"
					/>
				}
			>
				{text("display")}
				{changed ? <span aria-hidden="true" className={extras.dot} data-hub-display-changed="" /> : null}
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="end" sideOffset={4}>
					<Popover.Popup aria-label={text("display")} className={extras.display}>
						<SortSwitch {...props} />
						<DisplaySwitches {...props} />
						<Button density="compact" hierarchy="tertiary" onClick={() => onChange(DEFAULT_DISPLAY)}>
							{text("resetDisplay")}
						</Button>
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
