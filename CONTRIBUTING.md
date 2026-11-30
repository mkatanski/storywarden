# Contributing to Storywarden

Storywarden is in early development and maintained by one person on a best-effort basis. Bug reports, fixes and improvements are welcome. Before you start on a larger change, open an issue that describes it, so we can agree on the approach before you spend time on it.

Report a security vulnerability privately, never in a public issue: [`SECURITY.md`](SECURITY.md) says how.

## Contribution Terms

By opening a pull request, you license your contribution under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0). There is no contributor license agreement to sign. The Apache License lets the project ship your contribution under its own license, the [PolyForm Shield License 1.0.0](LICENSE), today and if that license changes later. The pull request template has a checkbox for these terms.

## Set Up

You need Git and Node.js in the version that `.nvmrc` names (`nvm use` picks it up). Development and CI use that version, Node 26. The apps run on Node 24.15 or newer, which `engines` in `package.json` declares: the database runs on Node's built-in `node:sqlite`, a release candidate from Node 24.15 on, and Claude Desktop runs the MCP server on the Node 24 of its Electron, so CI runs the end-to-end specs on Node 24.15.0 too. Nothing is compiled on install: the apps carry no native module. Then:

```sh
git clone https://github.com/mkatanski/storywarden.git
cd storywarden
nvm use
npm ci
git config core.hooksPath .githooks
```

The last line is optional. It enables the `pre-push` hook in `.githooks/`, which refuses a push to `main` on your machine, before GitHub's rule for `main` would.

To play while you work, copy `.env.example` to `.env`, set `STORYWARDEN_PROVIDER` and its API key, and run `npm run dev` ([`docs/playing-in-the-terminal.md`](docs/playing-in-the-terminal.md)). The tests need no API key: they drive the GM with scripted model clients.

## Scripts

The repository is an [Nx](https://nx.dev) workspace. Most npm scripts run Nx targets, which Nx caches; add `--skip-nx-cache` to run a target again. `format` and `format:check` run Prettier directly.

- `npm run dev`: build and start the TUI
- `npm test`: every project's specs and the end-to-end specs
- `npm run check`: type checking
- `npm run lint`: ESLint
- `npm run format` (or `npm run format:check`): Prettier
- `npm run module:check`: validate every module in `systems/`; `npm run module:check -- reference-adventure@0.1.0` checks one
- `npm run test:watch`: Vitest in watch mode over every project
- `npx nx run @storywarden/mcp-server:pack-extension`: build the MCP server and pack the Claude Desktop extension into `apps/mcp-server/extension/dist/storywarden.mcpb`

To run the specs of one project, name it: `npx nx test @storywarden/combat`. Arguments after `--` go to Vitest, with paths relative to the project: `npx nx test @storywarden/core -- src/mcp -t 'binds each tool'`. After you add or remove a dependency between projects, run `npx nx sync`.

[`docs/testing.md`](docs/testing.md) explains the test layout, the test helpers and the targeted runs.

## Before You Open A Pull Request

Run the full verification set, and fix what fails:

- `npm run format:check`
- `npm run lint`
- `npm run check`
- `npm test`
- `npm run module:check`

CI runs Prettier, `nx sync:check` and the same checks: on a pull request the tasks its change affects, on a push to `main` all of them.

ESLint runs typescript-eslint's strict, type-checked rules. Do not disable a rule with a comment or a per-file setting, and do not use `any`: fix the type or the code instead. When a change makes a doc wrong, fix the doc in the same pull request.

## Pull Requests And Merging

`main` changes only through pull requests: a GitHub ruleset rejects direct pushes and merges a pull request only when both CI jobs pass. Every pull request is squash-merged: its title becomes the subject of the one commit it lands as on `main`. Write the title as that commit subject, in the conventional form `<type>: <what changed>`, for example `fix: start the TUI and module-check through a symbolic link` (types: `feat`, `fix`, `refactor`, `test`, `docs`, `chore`). The description says why the change is needed, what it changes and how you checked it.

## Where Things Are

- `apps/`: the programs: the terminal app (`tui`), the MCP server (`mcp-server`), the module checker (`module-check`), and the end-to-end specs of the MCP server (`mcp-server-e2e`)
- `libs/`: one library per area of the game (audit, rules, characters, combat, checks, campaigns, narrative, game systems and play), plus `core` and `shared` under them, and the system-specific code in `libs/plugins/`
- `systems/`: the system modules, data that the engine loads ([`systems/README.md`](systems/README.md) describes the format)
- `docs/`: the documentation; [`docs/architecture/design.md`](docs/architecture/design.md) is the code's design, and [`docs/architecture/overview.md`](docs/architecture/overview.md) how a turn flows

If you work with a coding agent, [`CLAUDE.md`](CLAUDE.md) (also `AGENTS.md`) holds the repository's instructions for it, and `.claude/skills/` the skills it loads.
