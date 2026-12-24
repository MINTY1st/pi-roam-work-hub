// What a project's owner settled: its background, folded away, and its specs.

import { Button, Card, Heading, Stack, Text } from "@earendil-works/elanor-react";
import { AddIcon } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { Project, Spec } from "../own.ts";
import { SpecDetailDrawer, SpecForm, useDetail } from "./detail-drawer.tsx";
import { Disclosure, Section, useTexts } from "./hub-kit.tsx";
import styles from "./work-hub.module.css";

export function KnowledgeView({ project }: { readonly project: Project }) {
	const text = useTexts();
	const [isAdding, setIsAdding] = useState(false);
	const detail = useDetail<string>();
	const { background, specs } = project;
	return (
		<Stack align="stretch" gap="large">
			<Disclosure label={text("background")}>
				<Card className={styles.surfaceCard}>
					<p className={styles.written}>{background === "" ? text("noBackground") : background}</p>
				</Card>
			</Disclosure>
			<Section
				actions={
					<Button
						density="compact"
						hierarchy="secondary"
						iconStart={<AddIcon />}
						onClick={() => setIsAdding(true)}
					>
						{text("newSpec")}
					</Button>
				}
				title={text("specs")}
			>
				{isAdding ? <SpecForm onClose={() => setIsAdding(false)} projectId={project.projectId} /> : null}
				{specs.length === 0 && !isAdding ? <Text>{text("noSpecs")}</Text> : null}
				<ul className={styles.specGrid}>
					{specs.map((spec) => (
						<SpecCard key={spec.specId} onOpen={() => detail.show(spec.specId)} spec={spec} />
					))}
				</ul>
				<SpecDetailDrawer detail={detail} project={project} />
			</Section>
		</Stack>
	);
}

type SpecCardProps = { readonly spec: Spec; readonly onOpen: () => void };

/** A spec's title and how its detail starts; a press anywhere on the card opens all of it. */
function SpecCard({ spec: { specId, title, detail }, onOpen }: SpecCardProps) {
	return (
		<Card className={`${styles.surfaceCard} ${styles.interactiveCard}`} data-hub-spec={specId} render={<li />}>
			<Heading level={3} size={5}>
				<button aria-haspopup="dialog" className={styles.cardTitle} onClick={onOpen} type="button">
					{title}
				</button>
			</Heading>
			{detail === "" ? null : <p className={`${styles.written} ${styles.clamp3}`}>{detail}</p>}
		</Card>
	);
}
