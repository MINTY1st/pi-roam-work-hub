# Changelog

## [0.2.1] - 2026-12-24

### Added

- Every view has a "Back to chat" link at the start of its navigation. It opens Pi Roam's chat at its start.

## [0.2.0] - 2026-12-23

**Back up Pi Roam's data directory before you update.** This version adds a column to the stored projects, and 0.1.1 can't open them after that.

### Added

- A project can keep the ID of the brief it came from. The `handoff` tool takes it as `briefId`, refuses a second project from the same brief, and names the first one. The project's card and page show it.
- The server command `work-hub-status` tells the owner's own scripts how far the project of one brief is. It only reads. See the README for who can run it.

### Changed

- A stage's summary can have 2,000 characters instead of 400, so it can hold a plan. The page keeps its line breaks and scrolls a long one.

## [0.1.1] - 2026-12-23

First public npm release via Trusted Publishing (after `0.1.0` was staged on npm).

### Changed

- Organized plugin sources under `src/` by responsibility (Layout B).

## [0.1.0]

The first release.

### Added

- Projects with background, settled specs, decision records and an SVG diagram, each project copied as a Markdown brief in one click.
- Tasks on a Kanban board and on a timeline, linked to their Pi Roam sessions.
- Pipeline runs with three presets (`simple`, `standard` and `two_stage`), test and must-fix counts, and an approval gate only an owner can decide.
- Brief intake: notes, meeting minutes or a chat brainstorm in Markdown become a project, with a live preview.
- A sample project that fills an empty hub at one click.
- Six agent tools, each with its own switch.
- An entry in the title bar and in the coding rail, with the number of approvals waiting.
- English and Japanese texts, and layouts for desktop and phone.
