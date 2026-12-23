# Work Hub

A [Pi Roam](https://github.com/earendil-works/pi) plugin that keeps a Pi owner's work in one place: what each project is about, what was decided and why, what is being done, and what waits for approval. Only the Pi's owner sees it. A session's agents can read and write it through tools.

## Screenshots

The sample project, as one click loads it.

![The overview: a pipeline run that waits for approval, the numbers, the board in short and the projects](docs/screenshots/overview.png)

![The board, with a task in each of its four columns](docs/screenshots/board.png)

![An approval gate: a run of five stages, its tests and the owner's decision](docs/screenshots/gates.png)

![A project's diagram, drawn as SVG](docs/screenshots/diagram.png)

## First steps

An empty hub offers **Load sample project** on the Overview and on Projects. One click fills every view: specs, decision records, a diagram, tasks and a run that waits for your approval. Delete the project when you are done with it. Only an owner can load it; agents have no tool for it.

To start with your own work, open **Brief intake** and paste your notes.

## What it has

- **Projects.** Background, settled specs, decision records (context, decision, rationale, alternatives) and a diagram drawn as SVG. **Copy Markdown brief** copies a whole project as Markdown.
- **Board and timeline.** Tasks in four columns (Backlog, In progress, Review, Done), or by date. A task can link to the Pi Roam session it is worked on in.
- **Approval gates.** A pipeline run goes through the stages of its preset (see below). Each run shows its tests, its must-fix findings and its pull request. When a run waits for approval, the owner approves it or requests changes with a note.
- **Brief intake.** Paste notes, meeting minutes or a chat brainstorm in Markdown. List items under a Specs, Decisions or Tasks heading, and check boxes anywhere, become a project's specs, decision records and tasks. The preview follows as you type, and you can correct it before you create the project. It can start a pipeline run too.
- **Overview.** What needs attention comes first: runs waiting for approval and overdue tasks.

The entry in the title bar, and the one in the coding rail, show how many approvals wait. The texts are in English and Japanese. On a phone the board shows one column at a time and the timeline becomes an agenda.

## Pipeline presets

You pick a run's preset when you create it, and the run keeps it.

| Preset | Stages |
|---|---|
| `simple` | Draft → Review → Done |
| `standard` (the default) | Plan → Implement → Verify → Review → PR |
| `two_stage` | Design → Implement → Verify → Stage 1 → Stage 2 → PR |

Runs stored before there were presets become `two_stage` runs by themselves, with their stages and decisions as they were.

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

There is nothing to configure.

**Before you update to 0.2.0,** back up Pi Roam's data directory. 0.2.0 adds a column to the stored projects, and 0.1.1 can't open them after that.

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
- **No network.** The plugin makes no requests of its own and sends no telemetry. Pull request links must be `https://` and open in a new tab.
- **Text stays text.** Notes and diagram labels are never read as HTML.
- **Must-fix findings hold a gate.** While a run has any, the owner can approve it only by explicitly overriding them, and the override is recorded.

## Limitations

- The hub is one per Pi, shared by all its owners.
- It holds at most 200 projects, 500 tasks and 500 pipeline runs. A project has at most 100 specs, 100 decision records and a diagram of 30 nodes. A stage's summary has at most 2,000 characters.
- A pipeline run is a record. The plugin doesn't run tests, read pull requests or start the next stage; agents report progress, and the owner decides.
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
