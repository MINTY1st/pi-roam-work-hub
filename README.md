# Work Hub

A [Pi Roam](https://github.com/earendil-works/pi) plugin that keeps a Pi owner's work in one place: what each project is about, what was decided and why, what is being done, and what waits for approval. Only the Pi's owner sees it. A session's agents can read and write it through tools.

## What it has

- **Projects.** Background, settled specs, decision records (context, decision, rationale, alternatives) and a diagram drawn as SVG. **Copy Markdown brief** copies a whole project as Markdown.
- **Board and timeline.** Tasks in four columns (Backlog, In progress, Review, Done), or by date. A task can link to the Pi Roam session it is worked on in.
- **Devflow gates.** A devflow run goes through six stages: Design, Implement, Verify, Stage 1, Stage 2 and PR. Each run shows its tests, its must-fix findings and its pull request. When a run waits for approval, the owner approves it or requests changes with a note.
- **Duet handoff.** Paste requirement notes in Markdown. List items under a Specs, Decisions or Tasks heading, and check boxes anywhere, become a project's specs, decision records and tasks. The preview follows as you type, and you can correct it before you create the project.
- **Overview.** What needs attention comes first: runs waiting for approval and overdue tasks.

The entry in the title bar, and the one in the coding rail, show how many approvals wait. The texts are in English and Japanese. On a phone the board shows one column at a time and the timeline becomes an agenda.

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

## Agent tools

Each tool has its own switch in the plugin's tools settings.

| Tool | What it does |
|---|---|
| `read` | Reads projects, tasks and devflow runs |
| `write_knowledge` | Changes a project's fields, specs and decision records |
| `write_diagram` | Replaces a project's diagram |
| `manage_tasks` | Creates, changes, moves and deletes tasks |
| `update_devflow` | Starts a devflow run, or reports its progress |
| `handoff` | Creates a project from requirement notes |

- The tools work only in a session whose agents hold **Work on This device**. The server checks this at every call.
- An agent can ask for approval but can't give it, and can't move a run past a gate. It can't delete projects or runs either.
- `write_knowledge` and `manage_tasks` apply their changes in order. If one is refused, those before it stay written. A handoff is written whole or not at all.

Other plugins can import the tools' names, the app and the ID types from `@minty1st/pi-roam-work-hub/contract`.

## Privacy and security

- **Owner only.** The server gives the hub to the Pi's owners alone. For anyone else it refuses, and the page shows nothing. When someone stops being an owner, an open page loses the hub at once.
- **Agents see all of it.** An agent with the `read` tool can read every project in the hub, not only the one it works on. Switch the tool off where that isn't wanted.
- **Stored in Pi Roam.** The data is in the Pi's own database, unencrypted by this plugin. Don't keep passwords or tokens in it.
- **No network.** The plugin makes no requests of its own and sends no telemetry. Pull request links must be `https://` and open in a new tab.
- **Text stays text.** Notes and diagram labels are never read as HTML.
- **Must-fix findings hold a gate.** While a run has any, the owner can approve it only by explicitly overriding them, and the override is recorded.

## Limitations

- The hub is one per Pi, shared by all its owners.
- It holds at most 200 projects, 500 tasks and 500 devflow runs. A project has at most 100 specs, 100 decision records and a diagram of 30 nodes.
- A devflow run is a record. The plugin doesn't run tests, read pull requests or start the next stage; agents report progress, and the owner decides.
- Deleting a project deletes its tasks and devflow runs. There is no undo.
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
