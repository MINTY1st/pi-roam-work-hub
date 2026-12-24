# Changelog

## [0.6.0] - 2026-12-25

### Added

- The keyboard on the board: `j` and `k` step through the tasks, the arrow keys go around the columns, `Enter` opens a task, `[` and `]` move it a column, `p` and `Shift+p` change its priority, `c` starts a new task, `/` goes to the search and `?` shows the keys. Pi Roam's settings can change every one of them but the arrows, `Enter` and `Escape`.
- Drag and drop: drag a card with the mouse to another column. A move never starts a pipeline.
- A List view beside the Board, and a Display menu: order by priority or due date, choose what a task shows, and hide empty columns. Both are kept on this device.
- The runs under way in the coding rail, for owners: up to five, those that need you first, with their branch, pull request, checks and session.
- Chat width: Standard, Wide or Full, below the appearance, while **All of Pi Roam** is chosen. **Work Hub: Switch chat width** steps through them.
- The branch, the pull request and its checks in one strip right above the approval, in the hub, a task's drawer, beside the chat and in Pi Roam's Inbox, with links to the pull request's diff and checks.

### Changed

- What is chosen in the hub's navigation is a quiet fill, without the blue inner line. The focus ring stays.
- A run's branch and pull request moved from its links into the strip above the approval.
- There is no data migration: the hub's store is that of 0.5.0.

### Limitations

- Drag and drop needs a mouse or a trackpad. On a touch screen, use the card's buttons. The order within a column can't be changed.
- The rail shows five runs under way and counts the rest. It shows no worktree.
- Links to a pull request's diff and checks are for github.com only.

## [0.5.0] - 2026-12-25

### Added

- A light and dark skin for Pi Roam and Work Hub, with a quieter rail and tab strip, rounded composer, compact board, detail drawers and approval cards. Choose **All of Pi Roam**, **Work Hub only** or **Standard** from the hub's navigation, or cycle through them with **Work Hub: Switch appearance**.

### Changed

- Owners start with **All of Pi Roam**, including after an upgrade. Choose **Standard** to restore the old look. Other people's pages are unchanged. There is no server data migration.

### Limitations

- The choice is per person on this device. If browser storage is unavailable, it lasts for the page only. In **Work Hub only**, menus outside the hub keep Pi Roam's styling. The plugin registers the answer footer replacement in every mode, delegating to Pi Roam outside **All of Pi Roam**.

## [0.4.0] - 2026-12-24

**Back up Pi Roam's data directory before you update.** This version adds a table to the hub's store, for the requests it raises in Pi Roam's Inbox, and Pi Roam has no rollback for a plugin's data.

### Added

- Work Hub beside a session's chat, for owners only: press **+** (Add a view) and pick **Work Hub**. The board, the projects and the approvals show in one narrow column, the board one task column at a time. A session with linked tasks or runs starts on its own projects, with its own tasks first, and a switch shows everything.
- Pipeline gates in Pi Roam's own Inbox. Each gate that waits is raised there once, for the owner who started the run, or for Pi Roam's owner when the run has no such owner. That owner approves or requests changes there, and Work Hub records the decision.
- When a gate is decided in Work Hub, or its run ends, its request in the Inbox closes by itself as soon as the owner has a Pi Roam page open.

### Changed

- The task of a managed run follows it on the board: to In progress once a provider is connected to take the run, and to Review when the run reaches the PR stage or completes. It never moves back, and never to Done by itself.

## [0.3.0] - 2026-12-24

**Back up Pi Roam's data directory before you update.** This version adds fields to the stored pipeline runs, and 0.2 can't open them after that.

### Added

- Managed pipelines: an owner starts one from a Backlog task, then approves its design or plan, requests changes, or stops it. Only an owner can. Agents can't change or delete a managed run, or its task while the run is at work. An execution provider does the work, and Work Hub ships none.
- Provider plugins register in `WorkHubExecutionProviders`, from the new export `@minty1st/pi-roam-work-hub/contract/server`.
- An optional Markdown mirror: set `PI_ROAM_WORK_HUB_MIRROR_ROOT`, and the hub keeps a copy of itself in `.pi-roam/work-hub/` below that folder. The hub never reads it back.
- A run with a GitHub pull request shows its state, its checks and whether it conflicts. The host's `gh` reads them in the background, and the hub works without it. `PI_ROAM_WORK_HUB_DISABLE_GH_SYNC=1` turns this off, and `PI_ROAM_WORK_HUB_GH_HOSTS` allows more hosts than `github.com`.
- The board groups tasks in a lane per project, and each task has a short key.

### Changed

- Three screens instead of six: Board, Projects and Approvals. The hub opens on the board, and brief intake is a drawer on the Board and on Projects.
- Tasks and specs open their details in a drawer on the right. Cards are thinner, and their surfaces and status colors come from Pi Roam's design tokens.
- Projects are a list with progress, search and a status filter.
- Approvals show one stage's record at a time, below the run's steps.

### Removed

- The Overview, the timeline and the diagram view. Diagrams stay stored, and agents can still read and write them.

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
