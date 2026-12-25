# Work Hub

A [Pi Roam](https://github.com/earendil-works/pi) plugin that keeps a Pi owner's work in one place: what each project is about, what was decided and why, what is being done, and what waits for approval. Only the Pi's owner sees it. A session's agents can read and write it through tools.

## Screenshots

![The board: a project's lane with a task in each of its four columns, and above it an approval that waits](docs/screenshots/board.png)

![The approval inbox: a run of five stages, its tests and the owner's decision](docs/screenshots/gates.png)

![A task's drawer: its pipeline waits for the owner's decision](docs/screenshots/drawer.png)

## First steps

An empty hub offers **Load sample project** on the Board and on Projects. One click fills every view: specs, decision records, tasks and a run that waits for your approval. Delete the project when you are done with it. Only an owner can load it; agents have no tool for it.

To start with your own work, press **Brief intake** on the Board or on Projects and paste your notes.

## What it has

Three screens: Board, Projects and Approvals.

- **Appearance.** Choose **All of Pi Roam** (the default), **Work Hub only**, or **Standard** to restore Pi Roam's original look. Use **Appearance** in the hub's navigation or run **Work Hub: Switch appearance** to cycle through the choices. The browser remembers your choice on this device.
- **Board.** The hub opens here. Tasks stand in four columns (Backlog, In progress, Review, Done), in a lane per project. A card opens the task in a drawer. A task can link to the Pi Roam session it is worked on in.
- **Keyboard.** Press `j` or `k` to focus the next or previous task, then `Enter` to open it. Use `c` to create a task, `/` to search and `?` for shortcuts. On a focused task, `[` and `]` move it one column left or right. `p` cycles priority up and `Shift+p` cycles it down. Change the shortcuts in Pi Roam's key settings.
- **Drag and drop.** Drag a card to another column in the same lane. Moving a task never starts a pipeline. You can also use the arrow buttons on the card.
- **List and display.** Switch to **List** for one row per task. Open **Display** to sort by priority or due date, show or hide priorities, dates and tags, or hide empty columns. The browser remembers the view and settings on this device.
- **In the rail.** Only the owner sees the Work Hub section in the coding rail. It lists up to five active runs, with those awaiting approval first. Open a run there, copy its branch or follow its links to the pull request and session.
- **Chat width.** Only **All of Pi Roam** offers a choice of Standard, Wide or Full under **Appearance**. The setting applies to conversations, not the start screen.
- **Projects.** Background, settled specs, a decision log (context, decision, rationale, alternatives), tasks and pipelines. **Copy Markdown brief** copies a whole project as Markdown.
- **Approvals.** The inbox of every project's pipeline runs, those that need you first. A run goes through the stages of its preset (see below). Each run shows its tests, its must-fix findings and its pull request. When a run waits for approval, the owner approves it or requests changes with a note.
- **Brief intake.** Paste notes, meeting minutes or a chat brainstorm in Markdown. List items under a Specs, Decisions or Tasks heading, and check boxes anywhere, become a project's specs, decision records and tasks. The preview follows as you type, and you can correct it before you create the project. It can record a pipeline run too.
- **Pipelines from a task.** Start one in the drawer of a Backlog task, then approve it, request changes or stop it there or in the inbox. See [Pipelines that a provider executes](#pipelines-that-a-provider-executes).
- **Tasks that follow their pipeline.** A managed run moves its task to In progress when a provider takes it up, and to Review when it reaches the PR stage or completes. It never moves a task back, and never to Done: that stays with you.
- **In Pi Roam's inbox.** The gate of a pipeline run also waits in Pi Roam's own Inbox, for the owner who started the run. Decide it there, or press **Open in Work Hub** for the whole run. A gate decided in one place is over in the other.
- **Beside the chat.** In a session, press **+** (Add a view) and pick **Work Hub**. The board, the projects and the approvals open next to the conversation, with the session's own tasks first.
- **Pull requests as they are.** Before you approve, check the branch, pull request, CI results and conflicts together. Copy the branch or PR link, or jump to the diff or checks when available.

The entry in the title bar, and the one in the coding rail, show how many approvals wait. The texts are in English and Japanese. On a phone the board shows one column at a time.

## Pipeline presets

You pick a run's preset when you create it, and the run keeps it.

| Preset | Stages |
|---|---|
| `simple` | Draft → Review → Done |
| `standard` (the default) | Plan → Implement → Verify → Review → PR |
| `two_stage` | Design → Implement → Verify → Stage 1 → Stage 2 → PR |

Runs stored before there were presets become `two_stage` runs by themselves, with their stages and decisions as they were.

## Pipelines that a provider executes

A run is either a record that agents keep up to date, or a managed run that an execution provider works on. Work Hub ships no provider. One comes as another plugin.

1. Open a Backlog task, press **Start pipeline (Mark Ready)** and confirm the target and goal. Moving a card never starts anything.
2. With exactly one provider connected, the hub hands it one run at a time, the oldest first. Without one, the run waits, and the rest of the hub works as before.
3. The provider stops at the gate after the design or plan. **Approve & continue** lets it go on, **Request changes** asks for another design. Approval is refused while a must-fix finding is left, and there is no override.
4. **Stop** ends the run. Commits already pushed stay.

Only an owner can start, approve, send back or stop a managed run. An agent's tools can't, and they can't change or delete a run or a task that a provider works on. An owner stops a run before deleting it, its task or its project.

A provider plugin contributes a `WorkHubExecutionProvider` to the registry `WorkHubExecutionProviders` from `@minty1st/pi-roam-work-hub/contract/server`. The file's comments say what a provider must keep to: above all, the same `operationId` is one request, however often it arrives.

## Requirements

Pi Roam 1.10 or newer (tested with 1.11.0), which needs Node 26.15.1 or newer.

## Install

On the running Pi:

```sh
pi-roam plugin install npm:@minty1st/pi-roam-work-hub
```

Or from git:

```sh
pi-roam plugin install git:github.com/MINTY1st/pi-roam-work-hub
```

Pi Roam shows what it found and asks before it installs. You can also use **Add plugin** on the Plugins page. The plugin's name in Pi Roam is `minty.work-hub`.

To update it, or to remove it:

```sh
pi-roam plugin update npm:@minty1st/pi-roam-work-hub
pi-roam plugin remove npm:@minty1st/pi-roam-work-hub
```

**Before you update from 0.2,** back up Pi Roam's data directory. The stored pipeline runs get new fields, and 0.2 can't open them after that.

**Before you update to 0.2.0,** back up Pi Roam's data directory. 0.2.0 adds a column to the stored projects, and 0.1.1 can't open them after that.

## Settings

The hub works without any. These are environment variables of Pi Roam's server.

| Variable | What it does |
|---|---|
| `PI_ROAM_WORK_HUB_MIRROR_ROOT` | A folder that exists. The hub then keeps a Markdown copy of itself in `.pi-roam/work-hub/` below it. Not set: no copy |
| `PI_ROAM_WORK_HUB_GH_HOSTS` | More GitHub hosts whose pull requests may be asked about, separated by commas. Not set: `github.com` only |
| `PI_ROAM_WORK_HUB_DISABLE_GH_SYNC` | `1` or `true`: the hub never runs `gh` |

**The Markdown mirror** goes one way: the hub writes it and never reads it, and overwrites what you change there. It has an index, and for each project its background, specs, decision records and tasks. What looks like a token or a private key is masked, but don't rely on that. The folder has a `.gitignore` that keeps it out of Git.

**Pull requests** are read with the GitHub CLI, `gh`, as the computer user is signed in to it. The hub asks once when a run gets a pull request, and when the owner presses **Sync PR / CI**. Without `gh`, or when it isn't signed in, the run says so and everything else works.

## Agent tools

Each tool has its own switch in the plugin's tools settings.

| Tool | What it does |
|---|---|
| `read` | Reads projects, tasks and pipeline runs |
| `write_knowledge` | Changes a project's fields, specs and decision records |
| `write_diagram` | Replaces a project's diagram |
| `manage_tasks` | Creates, changes, moves and deletes tasks |
| `update_devflow` | Starts a pipeline run with a preset, or reports its progress |
| `handoff` | Creates a project from a brief, with a pipeline run if wanted |

- The tools work only in a session whose agents hold **Work on This device**. The server checks this at every call.
- An agent can ask for approval but can't give it, and can't move a run past a gate. It can't delete projects or runs either.
- `write_knowledge` and `manage_tasks` apply their changes in order. If one is refused, those before it stay written. A brief is written whole or not at all.

Other plugins can import the tools' names, the app and the ID types from `@minty1st/pi-roam-work-hub/contract`.

## Status command

Your own scripts can ask how far the project of one brief is. Give the project the brief's ID when it is created: `handoff` takes a `briefId` of 3 to 64 letters, digits, dots, hyphens or underscores that starts with a letter or digit. A second project with the same ID is refused, and the refusal names the first one. The ID can't be changed later. The Brief intake form has no field for it.

Pi Roam's server then answers the command `work-hub-status` on the socket `server.sock` in its data directory (`pi-roam status` shows where that is). Send one line of JSON and read the answer until the socket closes:

```json
{"kind":"command","name":"work-hub-status","args":{"briefId":"ABC-01"}}
```

| The answer | When |
|---|---|
| `{"kind":"answer","value":{"version":1,"kind":"found",…}}` | A project has exactly this ID, upper and lower case included |
| `{"kind":"answer","value":{"version":1,"kind":"not-found","briefId":"ABC-01"}}` | No project has it. The answer names no similar ones |
| `{"kind":"failed","error":"…"}` | The arguments are wrong |

What is found has the project's title and status, the number of tasks in each column, and the five pipeline runs that changed last. Each run has its stages with their summaries, its gate, test and must-fix counts, branch, pull request and the owner's last decision with its note. The project's texts, specs, decision records and diagram, the tasks' texts and the sessions stay out. The command only reads: it can't approve, change or list anything.

## Privacy and security

- **Owner only.** The server gives the hub to the Pi's owners alone. For anyone else it refuses, and the page shows nothing. When someone stops being an owner, an open page loses the hub at once.
- **One exception, `work-hub-status`.** Every process of the computer user that runs Pi Roam can run this command without signing in, an agent's shell included. A brief's ID is no secret: whoever knows or guesses it can read that one project's status. Don't write passwords, tokens or personal data into stage summaries or decision notes.
- **Agents see all of it.** An agent with the `read` tool can read every project in the hub, not only the one it works on. Switch the tool off where that isn't wanted.
- **Stored in Pi Roam.** The data is in the Pi's own database, unencrypted by this plugin. Don't keep passwords or tokens in it.
- **Network through `gh` only.** The plugin sends no telemetry. Its one request is `gh pr view` for a run's pull request, on `github.com` and the hosts you named. Set `PI_ROAM_WORK_HUB_DISABLE_GH_SYNC=1` to turn it off. Pull request links must be `https://` and open in a new tab.
- **The mirror is plain files.** Whoever can read its folder can read every project. Only the computer user can, unless you change that.
- **A provider is trusted code.** It gets the task's title, description and goal, and what it runs is its own affair.
- **Text stays text.** Notes are never read as HTML.
- **Must-fix findings hold a gate.** The owner can approve a recorded run that has any only by explicitly overriding them, and the override is kept. A managed run can't be approved with any.

## Limitations

- Dragging works on a desktop Board with a mouse only. There is no reordering within a column. Use the move buttons on a phone or in List view. The pane beside a chat has no Board shortcuts, dragging or List view.
- The rail shows at most five active runs. Open **Approvals** for the full list.
- Direct links to the diff and checks are for `github.com` only, even if you enable other hosts for sync. Worktree paths are not shown.
- In **Work Hub only**, menus and popovers that Pi Roam opens outside the hub keep their standard appearance.
- Work Hub uses Pi Roam's `AnswerFoot` replacement slot in every mode. It hands the footer back to Pi Roam outside **All of Pi Roam**, but another plugin cannot replace it at the same time.
- The hub is one per Pi, shared by all its owners.
- It holds at most 200 projects, 500 tasks and 500 pipeline runs. A project has at most 100 specs, 100 decision records and a diagram of 30 nodes. A stage's summary has at most 2,000 characters.
- The hub runs no tests and no stage by itself. Agents or a provider report progress, and the owner decides.
- A project's diagram is stored, and agents can read and write it, but no screen shows it.
- A provider is asked how a run is every 15 seconds.
- Only a person can answer a request in Pi Roam's Inbox. When a gate is decided in Work Hub or its run ends, the request there closes as soon as the owner has a Pi Roam page open.
- Deleting a project deletes its tasks and pipeline runs. There is no undo.
- Tested on Linux. macOS and Windows are not verified.

## Development

Needs Node 26.15.1 or newer.

```sh
npm ci --ignore-scripts
npm run check      # types, Biome and Pi Roam's plugin check
npm test           # rules, server, agent tools and package
npm run test:page  # page tests
```

The browser tests are separate and need a Chromium. Screenshots go to `PI_ROAM_SHOTS`.

```sh
CHROMIUM_BIN=/path/to/chrome-headless-shell npm run test:browser
```

## Publishing

An owner-pushed `vX.Y.Z` tag starts [the publishing workflow](https://github.com/MINTY1st/pi-roam-work-hub/blob/main/.github/workflows/publish.yml). The tagged commit must be in `main`, and the tag, `package.json`, `package-lock.json` and `plugin.json` must have the same version. The checks run without publishing credentials; a separate job publishes the verified tarball with provenance, and a third one creates the GitHub Release.

npm can't publish the first version of a package through Trusted Publishing, so publish that one by hand. Then, in the package's **Settings → Trusted Publisher**, select GitHub Actions, enter this repository and the workflow filename `publish.yml`, and leave the environment name empty. Don't push a release tag before that. No npm token or GitHub secret is needed.

## License

[MIT](LICENSE)
