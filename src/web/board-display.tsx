// How the board shows its tasks, chosen in its toolbar.

import { Button, Heading, SegmentedControl, Switch } from "@earendil-works/elanor-react";

import { Popover, usePopup } from "@earendil-works/pi-roam/v1/web";
import { useId, useRef } from "react";
import {
	type BoardDisplay,
	type BoardLayout,
	DEFAULT_DISPLAY,
	TASK_SORTS,
	type TaskSort,
} from "../domain/board-display.ts";
import { hubSkin, useAppearance } from "./appearance.tsx";
import styles from "./board-extras.module.css";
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

type DisplayProps = { readonly display: BoardDisplay; readonly onChange: (display: BoardDisplay) => void };

const isChanged = ({ sort, showsPriority, showsDue, showsTags, hidesEmptyColumns }: BoardDisplay) =>
	sort !== DEFAULT_DISPLAY.sort ||
	showsPriority !== DEFAULT_DISPLAY.showsPriority ||
	showsDue !== DEFAULT_DISPLAY.showsDue ||
	showsTags !== DEFAULT_DISPLAY.showsTags ||
	hidesEmptyColumns !== DEFAULT_DISPLAY.hidesEmptyColumns;

/** The tasks' order and what is shown of them, behind a button that says when it isn't as at first. */
export function DisplayMenu({ display, onChange }: DisplayProps) {
	const text = useTexts();
	const [mode] = useAppearance();
	const popup = usePopup();
	const button = useRef<HTMLButtonElement>(null);
	const changed = isChanged(display);
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger
				ref={button}
				render={
					<Button aria-label={text(changed ? "displayChanged" : "display")} density="compact" hierarchy="tertiary">
						{text("display")}
						{changed ? <span aria-hidden="true" className={styles.changed} data-hub-display-changed="" /> : null}
					</Button>
				}
			/>
			<Popover.Portal>
				<Popover.Positioner align="end" anchor={button} sideOffset={4}>
					<Popover.Popup
						aria-label={text("display")}
						className={styles.popup}
						data-hub-display=""
						data-hub-skin={hubSkin(mode)}
						finalFocus={button}
					>
						<Heading level={2} size={6}>
							{text("display")}
						</Heading>
						<DisplayFields display={display} onChange={onChange} />
						<Button
							density="compact"
							disabled={!changed}
							hierarchy="tertiary"
							onClick={() => onChange(DEFAULT_DISPLAY)}
						>
							{text("resetDisplay")}
						</Button>
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

function DisplayFields({ display, onChange }: DisplayProps) {
	const text = useTexts();
	const { sort, showsPriority, showsDue, showsTags, hidesEmptyColumns } = display;
	return (
		<>
			<SegmentedControl.Root<TaskSort>
				aria-label={text("sortField")}
				onValueChange={([next]) => {
					if (next !== undefined) onChange({ ...display, sort: next });
				}}
				value={[sort]}
			>
				{TASK_SORTS.map((value) => (
					<SegmentedControl.Item key={value} value={value}>
						{text("sort", value)}
					</SegmentedControl.Item>
				))}
			</SegmentedControl.Root>
			<Toggle
				checked={showsPriority}
				label={text("showPriority")}
				onChange={(on) => onChange({ ...display, showsPriority: on })}
			/>
			<Toggle checked={showsDue} label={text("showDue")} onChange={(on) => onChange({ ...display, showsDue: on })} />
			<Toggle
				checked={showsTags}
				label={text("showTags")}
				onChange={(on) => onChange({ ...display, showsTags: on })}
			/>
			<Toggle
				checked={hidesEmptyColumns}
				label={text("hideEmptyColumns")}
				onChange={(on) => onChange({ ...display, hidesEmptyColumns: on })}
			/>
		</>
	);
}

type ToggleProps = { readonly label: string; readonly checked: boolean; readonly onChange: (on: boolean) => void };

function Toggle({ label, checked, onChange }: ToggleProps) {
	const labelId = useId();
	return (
		<div className={styles.toggle}>
			<span id={labelId}>{label}</span>
			<Switch.Root aria-labelledby={labelId} checked={checked} onCheckedChange={(on) => onChange(on)}>
				<Switch.Thumb />
			</Switch.Root>
		</div>
	);
}
