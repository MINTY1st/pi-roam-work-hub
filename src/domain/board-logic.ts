// How the board tells projects and their tasks apart: colours, keys, lanes and progress. All pure.

import type { ProjectId } from "../contract.ts";

const PROJECT_TONES = [1, 2, 3, 4, 5, 6] as const;
export type ProjectTone = (typeof PROJECT_TONES)[number];

/** The project's colour, one of six: always the same for the same project. */
export function projectTone(projectId: ProjectId): ProjectTone {
	const hash = [...projectId].reduce((sum, letter) => (sum * 31 + (letter.codePointAt(0) ?? 0)) >>> 0, 0);
	return PROJECT_TONES[hash % PROJECT_TONES.length] ?? 1;
}
