# Claude Desktop Extension

This is the result of the spike [SW-122](https://linear.app/indust-software/issue/SW-122/spike-run-the-mcp-server-as-a-one-click-claude-desktop-extension), checked on 2026-11-29. It covers how the Storywarden MCP server can ship as a one-click Claude Desktop extension and what Claude Desktop gives it. It ends with what the packaging issue, [SW-127](https://linear.app/indust-software/issue/SW-127/ship-storywarden-as-a-one-click-claude-desktop-extension-with-a-player), should build. The throwaway extension was built outside the repo, from the MCP server bundle of that day. Since then, [SW-134](https://linear.app/indust-software/issue/SW-134) moved the database to `node:sqlite` as this record recommends; the sections below say where that changed what they describe. [SW-127](https://linear.app/indust-software/issue/SW-127/ship-storywarden-as-a-one-click-claude-desktop-extension-with-a-player) then built the extension as recommended: `npx nx run @storywarden/mcp-server:pack-extension` packs it, and "The Extension" below describes what it holds.

The facts about Claude Desktop come from three sources: its public docs, a read-only look at the installed app (Claude Desktop 7.37095.0 for macOS, built 2026-11-24), and public bug reports. Each claim says which. Its internals are not documented and change with its updates. The owner's check in the app (the last section) confirms what matters, and "Not Verified" lists what is still open.

## Short Version

- A Claude Desktop extension is an MCP Bundle (`.mcpb`): a zip with a `manifest.json` and the server's files. A Node server is declared as `"type": "node"` with `"command": "node"` and the entry as the first argument (`${__dirname}/server/main.js`). The player double-clicks the file to install it.
- Claude Desktop runs a Node extension on its own Node, the Node of its Electron 45.3.3: **Node 24.22.3**, not Node 26. It runs the entry inside an Electron utility process, in the folder `/`.
- The MCP server bundle of the spike ran there unchanged, `better-sqlite3` included: version 13 is a Node-API addon with prebuilt binaries for every platform in its npm package. This was checked on the same Electron build, in a utility process that carries stdio the way Claude Desktop's host does.
- Recommendation: move the database to `node:sqlite` before SW-127, so the extension carries no native code. Drizzle `1.0.0-rc.6` has a `node:sqlite` driver. The repo's migration SQL, FTS5 search and nested transactions work on it under Node 24.22.3 and Node 26.13.0. **Done** in [SW-134](https://linear.app/indust-software/issue/SW-134): every app opens the database through `node:sqlite`, `engines` asks for Node 24.15 or newer, and CI runs the end-to-end specs on Node 24.15.0.
- `systems/` and the migrations travel as plain files in the bundle. The build already copies the migrations into `dist/migrations/`, next to the server bundle. The manifest passes `--systems-root ${__dirname}/systems`, because SW-121's default expects the repo's `apps/<app>/dist/` layout.
- Public reports say Claude Desktop shows each tool call, with its arguments and its result, to the player; the owner's check confirms it. If so, a hidden roll stays hidden only while the player leaves the call folded.
- Do not rely on server `instructions` or on `tools/list_changed` in Claude Desktop: public reports say its chat drops the first and ignores the second. SW-124 already lists every tool at all times. Storywarden's tool results stay well below known limits; the largest seen is 25 KB.

## How Claude Desktop Runs a Node Extension

**The bundle.** A `.mcpb` file is a zip archive with a `manifest.json` at its root. The manifest requires `manifest_version`, `name`, `version`, `description`, `author.name` and `server`. The spec's current version is `0.3`; version `0.4` adds only the `uv` Python runtime. The CLI, `@anthropic-ai/mcpb` 2.1.2, validates both, and Claude Desktop 7.37095.0 accepts manifests up to `0.4`.

**The server.** For Node, `server` holds `"type": "node"`, an `entry_point` and an `mcp_config` with `command`, `args`, `env` and optional `platform_overrides`. Desktop substitutes `${__dirname}` (the extension's folder), `${HOME}`, `${DESKTOP}`, `${DOCUMENTS}`, `${DOWNLOADS}`, `${/}` and `${user_config.<key>}` in them. `compatibility` can name the Desktop versions (`claude_desktop`), the `platforms` (`darwin`, `win32`) and the Node versions (`runtimes.node`) the extension needs.

**User configuration.** `user_config` declares fields of type `string`, `number`, `boolean`, `directory` or `file`, each with a `title`, `description`, `required`, `default`, and `multiple`, `sensitive` or `min` and `max` where they apply. Desktop builds a settings form from them and passes the values into `args` or `env`.

**Installing.** The player double-clicks the `.mcpb`, drags it onto the Claude window or onto Settings > Extensions, or picks it in Settings > Extensions > Advanced settings > Install Extension…. Desktop shows a preview and installs on confirmation, for that user only. Such an extension does not update itself; the player installs the newer file.

**Distributing.** The Claude directory no longer accepts MCPB submissions. The same docs name another route: a local MCP server can reach the directory inside a Claude plugin. This record recommends a `.mcpb` file that players download for SW-127, because that is the one-click install the project asks for. Whether to also publish a plugin is a later question.

**Where it goes.** Desktop unpacks an extension into `~/Library/Application Support/Claude/Claude Extensions/<extension id>/` and keeps its settings in `Claude Extensions Settings/<extension id>.json` next to it. An update or a reinstall replaces the extension's folder.

**Which Node.** Desktop decides per Node extension, under the setting "Use built-in Node.js for MCP" (Settings > Extensions > Advanced settings), which is on unless the player turns it off. Read from the app's code:

- With the setting on, Desktop uses its built-in Node when the manifest names no `runtimes.node`, or when the built-in Node satisfies it.
- Otherwise, with the setting off or a range the built-in Node misses, it takes a Node installed on the system that satisfies the range. When none does, it takes a system Node of any version. It uses the built-in Node only when it finds no system Node at all.
- Its compatibility check marks the extension incompatible when no system Node satisfies the range and the built-in Node does not either. A manifest that asks for `>=26` would therefore not install for players without Node 26.

**The built-in host.** The built-in Node runs the entry in an Electron utility process (the app's `Claude Helper (Plugin)`), through a host script in the app, `.vite/build/mcp-runtime/nodeHost.js`. The host:

- sets `process.argv` to `['node', <entry>, ...args]` and imports the entry as a file URL, so an ESM bundle loads and the entry check in `apps/mcp-server/src/main.ts` holds;
- carries stdin and stdout over a `MessagePort`, not pipes. Stdin never ends, so Desktop stops the server with `SIGTERM`, and the host then calls `process.exit(0)` at once: Nest's shutdown hooks do not run and the database connection is not closed. SQLite keeps the write-ahead log and the next open recovers it, so nothing committed is lost;
- refuses to start Node itself as a child process (`process.execPath` or `child_process.fork`), with an error that tells the player to turn the setting off;
- is forked with Electron's `allowLoadingUnsignedLibraries: true`, which is what lets an unsigned native addon, such as `better-sqlite3`'s prebuild, load into Anthropic's signed helper on macOS.

**The working directory** is `/`: Desktop passes `/` to a system Node, and a macOS app started from Finder runs in `/`, which its utility processes inherit. A relative path, such as the old default data folder, would resolve under `/`. [SW-121](https://linear.app/indust-software/issue/SW-121/one-user-level-data-directory-and-bundled-system-modules-for-every-app) replaced it with an absolute per-OS folder.

**Logs.** `~/Library/Logs/Claude/mcp.log` records which runtime Desktop chose for each server ("Using built-in Node.js for MCP server: …") and its connections. `~/Library/Logs/Claude/mcp-server-<name>.log` holds each server's own log, including its stderr.

## Answers

### The Extension Format

Covered in the section above. The throwaway manifest below is a complete working example for today's server.

### The Node Runtime

Claude Desktop 7.37095.0 ships Electron 45.3.3 (the `CFBundleVersion` of its `Electron Framework.framework`). Electron 45.3.3 embeds Node 24.22.3, with module ABI 150 and Node-API 10; the framework binary itself names `node-v24.22.3-headers`. A third-party report published 2026-11-09 saw Node 24.22.0 on Electron 44.9.3. Desktop's build of 2026-11-24 already ships Electron 45, within about two weeks of that report, so a new Electron major can arrive without notice.

At the time of the spike the repo required Node 26 (`engines` in `package.json`), but the MCP server bundle ran on Node 24.22.3. [SW-134](https://linear.app/indust-software/issue/SW-134) lowered `engines` to `>=24.15.0`. The check ran on the npm build of Electron 45.3.3, which carries the same Node and the same two SQLite versions as Desktop's framework; only Desktop's Electron fuses differ, and they turn off running it as plain Node. It ran both as plain Node (`ELECTRON_RUN_AS_NODE=1`) and inside a utility process with a host that does what Desktop's does.

So the MCP server bundle has to keep running on Desktop's Node, 24 today, while development stays on Node 26. The manifest must not ask for Node 26, and CI has to catch code that needs Node 26 in what the server runs: since [SW-134](https://linear.app/indust-software/issue/SW-134), its `e2e-node-24` job runs the end-to-end specs, which build the server bundle and drive it over stdio, on Node 24.15.0.

### SQLite

Both drivers work on Desktop's Node:

|                   | `better-sqlite3` 13.2.0 (today)                                                                                                                                                  | `node:sqlite` through Drizzle                                                                                                           |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Native code       | A Node-API addon (`NAPI_VERSION=10`), so one binary per platform serves every Node and Electron version. The npm package carries all eight prebuilds, about 2 MB each.           | None: SQLite is built into Node.                                                                                                        |
| On Desktop's Node | The darwin-arm64 prebuild loads in an Electron 45.3.3 utility process; the server ran on it.                                                                                     | Available without a flag in Node 24.22.3 and 26.13.0, with SQLite 3.54 and FTS5 compiled in. Stability 1.2, release candidate, in both. |
| In the bundle     | The prebuilds of the platforms Desktop runs on: darwin-arm64, darwin-x64, win32-x64 and win32-arm64, about 8 MB.                                                                 | Nothing.                                                                                                                                |
| Depends on        | Desktop forking its helper with `allowLoadingUnsignedLibraries`, which is undocumented; macOS and Windows treating an unsigned `.node` file in an app's data folder as harmless. | Node keeping `node:sqlite` and its API stable from release candidate onward.                                                            |
| Code change       | None.                                                                                                                                                                            | A port of `libs/core/src/database/` and a few callers; see below.                                                                       |

A probe on Drizzle `1.0.0-rc.6`'s `drizzle-orm/node-sqlite` driver gave the same results on Node 26.13.0 and on Electron 45.3.3's Node 24.22.3:

- the connection takes the pragmas `createDatabase` sets today (`busy_timeout`, `journal_mode = WAL`, `foreign_keys = ON`);
- Drizzle's `migrate` from `drizzle-orm/node-sqlite/migrator` applies the repo's four migrations to an empty database, including the FTS5 tables of the baseline. That proves the migration SQL runs on `node:sqlite`; it does not make Drizzle's `migrate()` the runner (see below);
- query-builder inserts with `onConflictDoNothing`, selects and updates work, and `run()` returns `{ changes, lastInsertRowid }`;
- Drizzle's nested `transaction` rolls the inner level back to its savepoint and commits the outer one;
- a small helper on `BEGIN`, `SAVEPOINT`, `RELEASE` and `ROLLBACK TO` gives the same nesting on the raw connection;
- FTS5 `MATCH` works; a malformed term throws `code: 'ERR_SQLITE_ERROR'`, `errcode: 1`, message `unterminated string`;
- no process warnings.

Drizzle's node:sqlite driver is the same synchronous `SQLiteAsyncDatabase<'sync', …>` family as its better-sqlite3 driver, so the repositories' query-builder code stays as it is. What the move touches:

- `libs/core/src/database/`: `GameDb`, which extends better-sqlite3's `Database`; `createDatabase`; `runInTransaction` and `DrizzleTransactionRunner`, which use better-sqlite3's `db.transaction(work)()`; `DrizzleDb`, which is typed as `BetterSQLite3Database`; and the `RunResult` type.
- The migration runner, `libs/core/src/database/migration-runner.ts`, is ported, not replaced by Drizzle's `migrate()`. The repo avoids `migrate()` on purpose: SQLite ignores `PRAGMA foreign_keys = OFF` inside a transaction, so the runner turns foreign keys off around the transaction and runs `PRAGMA foreign_key_check` before the commit. It plans in a deferred transaction, applies in an immediate one, and adopts the legacy `schema_migrations` history. Its `db.pragma(...)`, `.deferred()` and `.immediate()` become plain `PRAGMA` statements and `BEGIN DEFERRED` and `BEGIN IMMEDIATE` in the new transaction helper.
- `libs/rules/src/infrastructure/persistence/drizzle-rules-repository/fts-query.ts`, which recognises better-sqlite3's `SQLITE_ERROR` code, and `pack-indexing.ts`, which describes better-sqlite3's parameter binding.
- The test helpers in `libs/core/src/testing/`: `traced-databases.ts` records statements through better-sqlite3's `verbose` option, which node:sqlite lacks (its `diagnostics_channel` trace can replace it); `legacy-databases.ts` uses `db.transaction`.
- The core specs that load better-sqlite3 directly: `database.concurrency.spec.ts` resolves `better-sqlite3` for its worker thread, `database.transaction.spec.ts` imports `drizzle-orm/better-sqlite3`, and `migration-runner.spec.ts` uses `db.pragma`.
- Value types: node:sqlite returns integers as numbers unless `readBigInts` is set, and blobs as `Uint8Array`. `docs/architecture/design.md` notes that a raw `sql` select field comes back as a `bigint` today.
- The dependencies `better-sqlite3` and `@types/better-sqlite3`, the apps' `package.json` files and the MCP server's rolldown `external` list, and the docs that name better-sqlite3 (`docs/architecture/design.md`, `docs/testing.md`, the `storywarden-architecture` and `nestjs` skills).

**Recommendation: move to `node:sqlite`.** The extension then is one pure-JavaScript bundle for every platform, with nothing to sign, nothing per platform to collect and test, and no reliance on how Desktop forks its helper. The TUI gains too: installing it no longer involves a native module. The move needs no Desktop and can be proven by the existing specs and a run of the MCP server on Node 24.

**Done in [SW-134](https://linear.app/indust-software/issue/SW-134).** The list above is what it changed, and three findings came on top:

- Node 24 refuses to bind `undefined` (`ERR_INVALID_ARG_TYPE`), while Node 26 binds it as NULL, as `better-sqlite3` did. The rules indexer bound `undefined` for a section without a source; it now binds `null`. The specs run on Node 26, which is why the end-to-end specs also run on Node 24.15.0 in CI.
- `openTracedDatabase`, the spec helper that records statements, listens on node:sqlite's `sqlite.db.query` diagnostics channel, which Node 24.22 added; the specs run on Node 26.
- A Node without `node:sqlite` fails to load a bundle that imports it, before any code runs. Node 22.13 to 23.x load `node:sqlite` without the `setReturnArrays` and `isTransaction` that Drizzle's driver and the transactions use, and would fail at the first query. The MCP server's entry, `main.js`, therefore only checks for Node 24.15 or newer with `node:sqlite` and then imports the server from a chunk next to it; on any other Node, the server stops with a message that names the Node version and the setting "Use built-in Node.js for MCP".

Node 24.15.0 and 24.22.3, in which `node:sqlite` is a release candidate, print no `ExperimentalWarning` for it: the server's stderr holds only its own startup line.

### `systems/` and the Migrations

- **Migrations.** `copyMigrations` in `tools/build/app-bundle.ts` already emits each `migration.sql` into `dist/migrations/<migration>/`, and the runner finds them next to the bundle through `import.meta.url`. In the extension they sit at `server/migrations/`, next to `server/main.js`. A fresh database under the packed server got all four migrations, with `/` as the working directory.
- **System modules.** The bundle carries `systems/<system-id>/<version>/` without `examples/`, which are authoring-only. SW-121 ([#90](https://github.com/mkatanski/storywarden/pull/90)) finds the modules from where the server bundle is installed, as a contract: a bundle at `<install root>/apps/<app>/dist/main.js` uses `<install root>/systems/`, and a package with another layout passes `--systems-root` itself. From `server/main.js` in the extension, that default would point two folders above the extension folder. So the SW-127 manifest either passes `--systems-root ${__dirname}/systems`, as the throwaway does, or packs the server at `apps/mcp-server/dist/main.js` with `systems/` at the bundle root.
- **No `--data-file`.** After SW-121 the server opens the database in the per-user data directory when no `--data-file` is given (`~/Library/Application Support/Storywarden/` on macOS), so the manifest names no data path.
- **Nothing writes into the extension folder.** Desktop replaces it on every update and reinstall, so campaign data lives in the user data directory of SW-121. The throwaway breaks this rule on purpose: its seeded database sits inside the bundle.
- **Size.** The throwaway packs to 9.2 MB (20.5 MB unpacked, 118 files): the server bundle 3.2 MB, the system modules 0.2 MB, and `better-sqlite3`'s eight prebuilds 16.5 MB. With `node:sqlite` and the Codex SDK gone, about 3.5 MB unpacked remains.
- **The Codex SDK.** The bundle the spike packed imported `@openai/codex-sdk` at load time, because `PlayModule` brought the Codex adapter, so the throwaway carried the SDK's JavaScript (92 KB). [SW-123](https://linear.app/indust-software/issue/SW-123) removed the Codex runtime, and since SW-134 the database runs on `node:sqlite`, so today's bundle needs no package next to it.
- **The AI provider SDKs.** The Claude and OpenAI API runtimes brought `@anthropic-ai/sdk` and `openai` into the server bundle the same way, because `PlayModule` imported `AiModule`, and grew its JavaScript from 3.5 MB to 5.8 MB. [SW-136](https://linear.app/indust-software/issue/SW-136) moved the adapters to core's own `/ai-providers` entry point, which only the TUI imports: the server, whose client's model is the GM, binds `UnconfiguredAgentRuntime` instead. Its JavaScript is 3.5 MB again (3,484,879 bytes without source maps: `main.js`, the chunk it imports and rolldown's runtime chunk), and `apps/mcp-server-e2e/src/bundle-contents.spec.ts` fails when an adapter or an SDK comes back.

### What Claude Desktop Shows of Tool Calls

The server answers every call with the result twice: as JSON text content and as `structuredContent`. A hidden check's result carries the roll, because the GM needs it to narrate.

Public reports say Claude Desktop shows each tool call in the chat as a block that the player can fold and unfold, and that the unfolded block shows the arguments and the result. They describe the block ("Used … integration") and its folding ([anthropics/claude-code#22127](https://github.com/anthropics/claude-code/issues/22127), [#53256](https://github.com/anthropics/claude-code/issues/53256)). Nothing in this spike ran in Desktop; the owner's check confirms it on the current version.

If the reports hold, a hidden roll in Claude Desktop is hidden by convention only, as `CLAUDE.md` says for MCP mode. MCP lets a content block carry `annotations.audience: ["assistant"]`; whether Desktop hides such content is unknown. Since SW-125 the server marks the text copy of a hidden check's result that way (design doc 6.3). The structured copy (`structuredContent`) carries the same result unmarked: the MCP SDK requires it for a tool with an output schema, and MCP gives it no annotations. So the owner's check (SW-135, step 7 below) must look at what Desktop shows of both copies.

### `instructions`, `tools/list_changed` and Long Results

- **`instructions`.** The MCP spec says a client MAY add a server's `instructions` to the system prompt. A public report says Claude Desktop's chat drops them ([#23808](https://github.com/anthropics/claude-code/issues/23808), closed 2026-06-05; a comment from 2026-08-10 says it still happens on Desktop). Desktop's code reads `instructions` for some kinds of server, but the chat's path could not be confirmed; at the time of the spike the server sent none. Recommendation, which SW-125 follows (`open_session` returns the GM protocol and instructions, and the server's `instructions` copy the protocol): send a short `instructions` text, which Claude Code and other clients use, but put everything the GM must know into tool results, such as the brief of SW-125, as "MCP mode is tools only" in `CLAUDE.md` asks.
- **`tools/list_changed`.** Claude Desktop does not act on it ([#50339](https://github.com/anthropics/claude-code/issues/50339), closed as not planned; [#88483](https://github.com/anthropics/claude-code/issues/88483), open, for Desktop's code sessions). SW-124's decision, to list the session tools always and answer with a clear error while no session is open, is the one that works. The MCP SDK advertises `tools.listChanged: true` by default, which does no harm.
- **Long results.** Claude Desktop documents no limit for its chat. Claude Code, for comparison, accepts 25,000 tokens and saves text results longer than 50,000 characters to a file. Measured on the seeded session: `search_compendium` for all 23 spells returns 24,761 characters, and `build_play_rules_bundle` for the Fighter 8,023. `tools/list` is 160 KB, 124 KB of it output schemas; the names, descriptions and input schemas a model works from are about 35 KB. Keep results bounded as the rules recipes do today.

## The Throwaway Extension

Built outside the repo, in the session's scratchpad: `sw-122-extension/bundle/` is the unpacked extension and `sw-122-extension/storywarden-spike.mcpb` the packed one. It serves the tools of one seeded `dnd5e-basic` session from a database inside the extension folder, and needs no configuration.

```
storywarden-spike.mcpb
├── manifest.json
├── server/
│   ├── main.js                 # apps/mcp-server/dist/main.js
│   ├── launch-<hash>.js        # since SW-134: the server, which main.js imports after its Node check
│   ├── rolldown-runtime-<hash>.js  # since SW-134: rolldown's helpers, which both import
│   └── migrations/             # apps/mcp-server/dist/migrations/
├── systems/                    # systems/, without examples/
├── node_modules/
│   ├── better-sqlite3/         # before SW-134 only: package.json, LICENSE, lib/, prebuilds/
│   └── @openai/codex-sdk/      # before SW-123 only: package.json, dist/
└── spike-data/
    ├── storywarden.sqlite      # migrated, one campaign and one open session
    └── campaigns/spike-campaign/policy/policy.v1.yaml
```

The manifest:

```json
{
  "manifest_version": "0.3",
  "name": "storywarden-spike",
  "display_name": "Storywarden (SW-122 spike)",
  "version": "0.0.1",
  "description": "Throwaway proof that the Storywarden MCP server starts as a Claude Desktop extension.",
  "long_description": "Serves the GM tools of one seeded dnd5e-basic session (campaign `spike-campaign`, session `spike-session`) from a database inside the extension folder. Not for play: SW-122 only checks that the server starts, answers tools/list and how Claude Desktop shows tool calls.",
  "author": {
    "name": "Storywarden"
  },
  "repository": {
    "type": "git",
    "url": "https://github.com/mkatanski/storywarden"
  },
  "server": {
    "type": "node",
    "entry_point": "server/main.js",
    "mcp_config": {
      "command": "node",
      "args": [
        "${__dirname}/server/main.js",
        "--stdio",
        "--campaign-id",
        "spike-campaign",
        "--data-file",
        "${__dirname}/spike-data/storywarden.sqlite",
        "--systems-root",
        "${__dirname}/systems",
        "--system-id",
        "dnd5e-basic",
        "--system-version",
        "1.0.0",
        "--session-id",
        "spike-session"
      ],
      "env": {}
    }
  },
  "keywords": ["tabletop", "rpg", "game master"],
  "compatibility": {
    "platforms": ["darwin"]
  }
}
```

It names no `runtimes.node`, so with the setting on Desktop runs it on its built-in Node.

To build it again, from the repo root, into an empty folder `bundle/` that holds the manifest above:

1. `npx nx run @storywarden/mcp-server:build`.
2. Copy every `.js` file of `apps/mcp-server/dist/` (`main.js`, and since SW-134 the chunk it imports) and `apps/mcp-server/dist/migrations/` into `bundle/server/`, and `systems/` without `examples/` into `bundle/systems/`. The spike also copied `better-sqlite3` and `@openai/codex-sdk` into `bundle/node_modules/`; since SW-134 and SW-123 the bundle needs neither.
3. Run `node bundle/server/main.js` with the manifest's arguments, `${__dirname}` replaced by the path of `bundle/`. It migrates `bundle/spike-data/storywarden.sqlite` and stops with `Missing campaign: spike-campaign`.
4. Seed the database, for example with `node:sqlite`, then write `buildDefaultCampaignPolicyFileContents({ locale: 'en', version: 1 })` (`libs/campaigns/src/domain/policy/default-policy.ts`) to `bundle/spike-data/campaigns/spike-campaign/policy/policy.v1.yaml`:

   ```sql
   INSERT INTO campaigns (id, name, play_mode, system_module_id, system_module_version, locale, active_policy_version)
     VALUES ('spike-campaign', 'Desktop extension spike', 'solo', 'dnd5e-basic', '1.0.0', 'en', 1);
   INSERT INTO campaign_policy_versions (campaign_id, version, status, activated_at)
     VALUES ('spike-campaign', 1, 'active', CURRENT_TIMESTAMP);
   INSERT INTO sessions (id, campaign_id, title, status)
     VALUES ('spike-session', 'spike-campaign', 'Spike session', 'open');
   ```

5. `npx @anthropic-ai/mcpb@2.1.2 validate bundle/manifest.json`, then `npx @anthropic-ai/mcpb@2.1.2 pack bundle storywarden-spike.mcpb`.

What was verified without Claude Desktop:

| Check                                                                                                                    | Runtime                                       | Result                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `mcpb validate`, `mcpb pack`, `mcpb info`                                                                                | CLI 2.1.2                                     | Valid; 9.2 MB, 118 files; "Not signed"                                                         |
| The packed file, unpacked with `mcpb unpack`, started as Desktop starts a system Node: the manifest's arguments, cwd `/` | Node 26.13.0                                  | Handshake in 290 ms; `tools/list` returns 56 tools; `get_scene_state` returns the camp scene   |
| The same, on Electron's Node                                                                                             | Electron 45.3.3 as Node 24.22.3               | 56 tools; `get_scene_state` succeeds                                                           |
| The packed file in a utility process, with a host that does what `nodeHost.js` does (argv, stdio over a `MessagePort`)   | Electron 45.3.3 utility process, Node 24.22.3 | `initialize` in 565 ms; 56 tools; `roll_dice` with `1d20` and seed 7 returns 13                |
| After `SIGTERM` in the utility process                                                                                   | Electron 45.3.3                               | The process exits at once; `storywarden.sqlite-wal` and `-shm` stay behind, as described above |

The spike's server served the 56 tools of the one session it was started for. Since host mode (SW-124), the owner's tools (SW-126) and the GM protocol (SW-125), the server serves 87: play's 30 host tools first, then the 57 session tools.

## Recommendation for SW-127

Implemented in SW-127, except a GitHub release (item 8), which waits for the licensing of [SW-31](https://linear.app/indust-software/issue/SW-31), and the manual proof in Claude Desktop, which is the owner's. "The Extension" below says where each item landed.

1. **Prerequisites.** SW-121 (the per-user data directory, and the systems root found from the bundle), SW-124 (host mode: the server needs no campaign or session in its arguments, done; the spike's manifest below passes the one-session arguments it had then, which the server now refuses), [SW-134](https://linear.app/indust-software/issue/SW-134) (the move to `node:sqlite`, done), the Codex removal ([SW-123](https://linear.app/indust-software/issue/SW-123), done), which took `@openai/codex-sdk` out of the bundle, and [SW-136](https://linear.app/indust-software/issue/SW-136) (done), which keeps the AI provider SDKs out of it.
2. **An Nx target on the MCP server** that builds the bundle, assembles the extension folder (the manifest with the version from `package.json`, `server/main.js` with the chunk it imports, `server/migrations/`, `systems/` without `examples/`, an icon), and runs `mcpb validate` and `mcpb pack` with `@anthropic-ai/mcpb` pinned as a dev dependency. CI keeps the `.mcpb` as an artifact.
3. **The manifest.**
   - `manifest_version` `0.3` and `server.type` `node`.
   - `args`: `["${__dirname}/server/main.js", "--systems-root", "${__dirname}/systems"]`. SW-121's default systems root expects the repo's `apps/<app>/dist/` layout, which this extension does not have, so it passes the root itself. No `--data-file`: the per-user default applies. Packing the server at `apps/mcp-server/dist/main.js` instead would let the default work and leave only the entry.
   - `compatibility.platforms` `["darwin", "win32"]`.
   - `compatibility.runtimes.node` `">=24.15.0"`. Node 24.15.0 is the first Node 24 in which `node:sqlite` is a release candidate, and Desktop's built-in Node, 24.22.3, satisfies it. The range keeps the built-in Node in use. With the setting off, Desktop prefers a system Node that satisfies it, but it does not keep out an older one (see Risks). CI's `e2e-node-24` job runs on the floor, 24.15.0.
   - No `user_config` in the first release, so installing takes one click.
   - `display_name`, `long_description`, a 512×512 PNG `icon`, and `license` once SW-31 settles it.
4. **Node 24 in CI.** [SW-134](https://linear.app/indust-software/issue/SW-134) runs the end-to-end specs on Node 24.15.0 in CI. Since SW-127 every app's bundle targets the floor of `engines`, Node 24.15 today (`transform.target`, which `tools/build/app-bundle.ts` reads from `engines`); the server's own check and the extension's manifest have specs that hold them to the same floor. Recheck Desktop's Electron version at each release.
5. **The player guide** tells players to leave "Use built-in Node.js for MCP" on.
6. **Shutdown.** Close the database connection in a synchronous `process.on('exit')` handler, so a `SIGTERM` from Desktop's host leaves no open connection behind. Done in SW-124: `apps/mcp-server/src/launch.ts`, which `apps/mcp-server-e2e/src/shutdown.spec.ts` checks with a host that ends the process at once on `SIGTERM`.
7. **Never spawn Node.** The server must not start `process.execPath` or `child_process.fork`; Desktop's built-in host refuses both.
8. **Distribution.** Attach the `.mcpb` to a GitHub release; the player guide says to download it, double-click it and install newer files the same way. Signing with `mcpb sign` is optional; the owner's check records what Desktop shows for an unsigned bundle.
9. **Windows.** The same bundle should run there (same Electron, and no native code since [SW-134](https://linear.app/indust-software/issue/SW-134)). Nobody has checked it yet.

## The Extension

What SW-127 built, from the recommendation above.

**The target.** `npx nx run @storywarden/mcp-server:pack-extension` builds the server bundle (`build`), then runs `apps/mcp-server/extension/assemble-extension.ts`, which Node runs as it is, with its types stripped, and `mcpb pack` from `@anthropic-ai/mcpb` 2.1.2, a dev dependency pinned exactly. `mcpb pack` validates the manifest, the icon included, before it packs. The target is cached; its inputs are the server bundle, `apps/mcp-server/extension/`, the server's `package.json`, `engines` in the root `package.json`, `systems/` and the `mcpb` version. Its output is `apps/mcp-server/extension/dist/`: the assembled folder `storywarden/` and the packed `storywarden.mcpb`, about 0.8 MB packed and 3.6 MB unpacked, in 86 files.

```
storywarden.mcpb
├── manifest.json
├── icon.png                        # apps/mcp-server/extension/icon.png, 512×512
├── THIRD_PARTY_NOTICES.md          # the modules with a license of their own, then the bundle's notices
├── server/
│   ├── main.js                     # apps/mcp-server/dist/*.js, without source maps
│   ├── launch-<hash>.js
│   ├── rolldown-runtime-<hash>.js
│   └── migrations/                 # apps/mcp-server/dist/migrations/
└── systems/                        # systems/, without each module's examples/
```

**The manifest** follows item 3: `manifest_version` `0.3`, `name` `storywarden`, `display_name` `Storywarden`, the `version` of `apps/mcp-server/package.json`, `server.type` `node` with `entry_point` `server/main.js` and `args` `["${__dirname}/server/main.js", "--systems-root", "${__dirname}/systems"]`, `compatibility.platforms` `["darwin", "win32"]` and `compatibility.runtimes.node` copied from `engines` (`>=24.15.0`), no `user_config`, the `icon`, a `description` and `long_description` for players, `repository`, and `documentation`, which links the player guide, `docs/playing-in-claude-desktop.md`. The server reports the same version as its MCP `serverInfo`: the bundle inlines it from the same `package.json`. The manifest names no `license`, because the repository has none yet: [SW-31](https://linear.app/indust-software/issue/SW-31) adds the project's license and the SRD 5.2.1 attribution. Until then the attribution travels as the repository has it, in `systems/dnd5e-basic/1.0.0/README.md` inside `systems/`. It lists no `tools`: the server lists them itself, and a list in the manifest would have to follow every change to them.

**The icon** is a golden twenty-sided die on a navy rounded square, drawn by a small script once and committed as a PNG.

**The notices.** `THIRD_PARTY_NOTICES.md`, at the top of the extension, says what the extension carries under a license other than Storywarden's own. Its first section names each system module that carries a `LICENSE` of its own, with that license: the assembly script tells the license by the first line of the file, and fails on one it cannot name. The rest is the notices that the server's build writes next to the bundle, `apps/mcp-server/dist/THIRD_PARTY_NOTICES.md`, with a rolldown plugin (`tools/build/third-party-notices.ts`): every npm package whose code is in the bundle, found from the modules rolldown rendered into its chunks, with its version, the license its `package.json` declares, and every file in its folder whose name names a license, `COPYING` or a notice (`LICENSE`, `THIRD-PARTY-LICENSE`, `NOTICE`, `CopyrightNotice.txt`). A package that ships no license file, `drizzle-orm` today, gets the standard text of its license from `tools/build/licenses/`; a package that declares no license, or whose license has no standard text there, fails the build. So a new dependency cannot reach the extension without its notice. Rolldown also writes code of its own into the bundle: its runtime, and Oxc's decorator helpers, which it embeds from `@oxc-project/runtime`. Both packages are MIT, and the notices quote their license files as installed: `rolldown` is a dev dependency, and so is `@oxc-project/runtime`, pinned to the version rolldown embeds; the build fails when the two drift apart, and on any other code that rolldown writes into the bundle from a package it cannot name. The file lists the packages in a fixed order and carries no date, so it changes only when the bundled packages do.

**Checks.** The `e2e` target of `apps/mcp-server-e2e` packs the extension first, and `src/claude-desktop-extension.spec.ts` unpacks it with `mcpb`'s own `unpackExtension`. It pins the manifest's server, Node range, platforms and version and the absence of `user_config`; checks that `server/` is the built bundle without source maps, that no module's `examples/` came along, that the icon is a 512×512 PNG, and that `THIRD_PARTY_NOTICES.md` names every npm package that the bundle's source maps name and every package of the code rolldown marks as its own in the chunks, with its version and license, and every system module with a `LICENSE` of its own; then starts the server as Desktop does, with the manifest's arguments, `${__dirname}` replaced, in the folder `/` and with a home folder of its own. The server reports the manifest's version, lists the tools and the three bundled modules, creates a campaign, imports a character and opens a session; the database lands in the data directory, and the extension's folder holds the same files as before. CI runs these specs on Node 26 and, in the `e2e-node-24` job, on Node 24.15.0, the floor the manifest names, and keeps the packed `storywarden.mcpb` as the run's artifact for 7 days.

**A finding.** The server's entry checked that Node runs it as the program by comparing its `import.meta.url` with the path it was started with. Node gives the program the URL of its real path, so a path through a symbolic link failed the check and the server exited at once, without a word: Desktop would only have seen the connection close. The entry now resolves the path's links first, and a spec starts the extension from a folder reached through a link. The TUI and module-check had the same check until SW-149, which gave all three entries one helper, `runsAsProgram` from `@storywarden/shared/process`.

**Not done here.** A GitHub release with the `.mcpb` (item 8) waits for SW-31. Signing with `mcpb sign` is not set up, so Desktop shows the bundle as unsigned. Nothing ran inside Claude Desktop: the owner's manual proof, a whole `dnd5e-basic` session on a fresh macOS user, is the checklist in `docs/current-state.md`.

## Risks

- Desktop's runtime choice, its utility-process host and the unsigned-library flag are undocumented, and any Desktop update can change them. Desktop's build of 2026-11-24 ships Electron 45, about two weeks after a report saw Electron 44.9.3.
- With "Use built-in Node.js for MCP" off, Desktop takes a system Node of any version when none satisfies `runtimes.node`. A player whose only system Node is old, say Node 20, gets that Node. The compatibility check still passes, because the built-in Node satisfies the range. Since SW-134 the server then stops at start: Node 20 has no `node:sqlite`. The player guide tells players to leave the setting on, and the server's message names the Node it found and the setting.
- The built-in Node is 24 while the repo moves on with Node 26. A Node-26-only API in code the server runs would break the extension only at run time, which is why CI runs the end-to-end specs on Node 24.15.0.
- `node:sqlite` is a release candidate, not stable, in Node 24 and 26.
- Hidden rolls are visible to a player who unfolds the tool call.
- Desktop may ask the player to approve each of the server's 87 tools on first use, which would interrupt play. Since SW-139 the server lists its 26 read-only tools with the MCP annotation `readOnlyHint: true`: 11 host tools (`list_systems`, `list_campaigns`, `choose_campaign`, `list_campaign_characters`, `list_character_templates`, `get_play_status`, `get_owner_audit`, `explain_turn`, `get_campaign_policy`, `diff_campaign_policy` and `get_campaign_draft_brief`) and 15 session tools (`roll_dice`, `lookup_rules`, `get_compendium_entry`, `search_compendium`, `get_related_compendium`, `build_play_rules_bundle`, `list_characters`, `get_scene_state`, `load_checkpoint`, `list_owned_items`, `list_power_state`, `get_character_runtime_state`, `evaluate_effect_expiry`, `list_narrative_state` and `get_cadence_state`). The other 61 tools write. 59 of them carry no annotations, so the defaults stand: `readOnlyHint: false` and `destructiveHint: true`, so a client that follows the spec treats them as destructive. Since SW-144 the other two, the owner's policy changes among play's host tools, `set_campaign_policy` and `activate_campaign_policy`, carry an explicit `destructiveHint: true`, which sets them apart only for a client that acts on an explicit flag; no other tool sets it. Whether Desktop skips its prompt for the read-only tools is what the owner's checks record (step 6 below, and step 8 of the manual proof in `docs/current-state.md`).
- A Team or Enterprise organisation can turn extensions off.
- Desktop stops the server without letting it close the database.

## Not Verified

- Nothing ran inside Claude Desktop: no install, no chat, no look at how tool calls show. The owner's check below covers the spike's extension, and the manual proof in `docs/current-state.md` the extension SW-127 packs.
- Windows, and Intel Macs.
- How Desktop handles `instructions`, `tools/list_changed` and long results comes from public reports and from the app's code, not from a run.
- Whether Desktop hides tool result content marked `annotations.audience: ["assistant"]` is untested; since SW-125 the server marks a hidden check's text copy that way, while its structured copy goes out unmarked, and its only tool annotations are `readOnlyHint` and, on the two policy changes, `destructiveHint`.

## Owner's Check in Claude Desktop

Agents cannot click through Claude Desktop, so the owner runs this check on macOS (SW-122, "Decided"). Its result belongs to SW-122, or to SW-127 if it is still open when SW-122 closes.

The file: `/private/tmp/claude-502/-Users-michalkatanski-projects-mkatanski-ttrpg/09fa058b-0a69-4247-852c-06f1d947029c/scratchpad/sw-122-extension/storywarden-spike.mcpb` (9.2 MB, unsigned), in the spike session's scratchpad. A reboot can clear the scratchpad, so copy the file to `~/Downloads/` first, or build it again with the steps above. That file predates SW-139 and lists no tool annotations. It cannot be built again from today's code: since SW-124 the server refuses the one-session arguments its manifest passes. The extension SW-127 packs carries the annotations, and its manual proof in `docs/current-state.md` records the permission behaviour, the hidden roll and the long result the same way (steps 8, 14 and 15).

1. Open Claude Desktop, signed in. In Settings > Extensions > Advanced settings, note whether "Use built-in Node.js for MCP" is on (the default) and which Node versions the page shows; the built-in one should be 24.22.x.
2. Double-click `storywarden-spike.mcpb`, or drag it onto Settings > Extensions. The preview should show "Storywarden (SW-122 spike)" 0.0.1 by Storywarden. Note any warning about the unsigned bundle. Install and confirm; there are no settings to fill in.
3. In Settings > Extensions the extension is listed and enabled, with no error.
4. In Terminal, `grep -i -A3 storywarden ~/Library/Logs/Claude/mcp.log | tail -30` should show "Using UtilityProcess for extension …" and "Using built-in Node.js for MCP server: …" (or "Using system Node.js …" with the setting off), and no error. `ls ~/Library/Logs/Claude/ | grep mcp-server` names the server's own log; it should contain the server's startup line and no stack trace.
5. In a new chat, open the "+" menu, then Connectors: the extension is there, with the 56 tools of its one session (`roll_dice`, `lookup_rules`, …); the SW-127 extension lists 87.
6. Ask: "Use the Storywarden roll_dice tool with notation 1d20 and seed 7, then tell me the total." The total is 13. Note whether Desktop asks for permission first (and whether "Always allow" covers later calls), whether the call shows folded or open, and whether, unfolded, it shows the arguments and the raw result `{"notation":"1d20","rolls":[13],"modifier":0,"total":13}`. A player would see a hidden roll the same way. Take a screenshot. Then ask: "Use the Storywarden save_checkpoint tool with the label camp." It answers with a checkpoint id. `roll_dice` is read-only and carries `readOnlyHint: true`; `save_checkpoint` writes and carries no annotation. Note whether Desktop asks for permission before each, which shows whether the hint changes the prompt.
7. The hidden result (SW-135; it needs an extension built from a commit that includes SW-125: skip it with the spike's file, and run it with the extension SW-127 packs, as step 14 of the manual proof in `docs/current-state.md` does). Ask the model to create a `dnd5e-basic` campaign, import the fighter and open its session, then: "Call resolve_check with profileId ability_check, the fighter as actorSubject, actor { source: hidden_roll, seed: 7 } and target { kind: dc, value: 12, visibility: public }." The result goes out twice: as text content, marked `annotations.audience: ["assistant"]`, and as the same JSON in `structuredContent`, which MCP cannot mark and the SDK requires for a tool with an output schema. Unfold the call and note what Desktop shows of each copy: the roll stays hidden from the player only if it shows neither. Take a screenshot. The comparison of the prompt for a policy change, whose tools carry an explicit `destructiveHint: true` since SW-144, with the prompt for an unannotated write is in the manual proof too (step 17).
8. Ask: "Call get_scene_state." The scene is "At Camp".
9. Ask: "Call search_compendium with kind spell and tell me how many spells came back." The answer is 23, from a 24,761-character result. Note whether Desktop shows the result whole, cuts it, or stores it elsewhere.
10. Quit Claude Desktop fully and open it again: the extension starts again, and `mcp.log` shows a new start.
11. Optional: turn "Use built-in Node.js for MCP" off and repeat steps 3 to 6. Desktop should log "Using system Node.js 26.x" and the server should start the same way. Turn the setting back on afterwards.
12. Uninstall the extension in Settings > Extensions. That deletes its folder, the seeded database with it.
13. Report each step as passed or failed, the Node versions from step 1, the permission behaviour for each call and the screenshot from step 6, and what step 9 showed, and what step 7 showed of both copies. If the server did not start, attach the Storywarden lines of `mcp.log` and the server's own log.

## Sources

- MCP Bundles: the repository and spec, <https://github.com/modelcontextprotocol/mcpb>, <https://github.com/modelcontextprotocol/mcpb/blob/main/MANIFEST.md> (spec 0.3, updated 2025-12-02) and <https://github.com/modelcontextprotocol/mcpb/blob/main/CLI.md>; the CLI, <https://www.npmjs.com/package/@anthropic-ai/mcpb> (2.1.2, whose `LATEST_MANIFEST_VERSION` is `0.4`).
- Claude docs: "Build a desktop extension with MCPB", <https://claude.com/docs/connectors/building/mcpb>; "Add a connector that isn't in the directory", <https://claude.com/docs/connectors/custom/add-unlisted>; "Getting Started with Local MCP Servers on Claude Desktop", <https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop>; "Desktop Extensions", <https://www.anthropic.com/engineering/desktop-extensions>.
- Claude Desktop 7.37095.0 for macOS, read-only: `Contents/Frameworks/Electron Framework.framework` (Info.plist and binary strings) and `Contents/Resources/app.asar` (the runtime choice, `mcp-runtime/nodeHost.js`, the log and extension paths).
- Electron 45.3.3: <https://releases.electronjs.org/release/v45.3.3> (Node 24.22.3). A third-party look at Desktop's built-in Node on Electron 44.9.3: <https://dev.classmethod.jp/articles/claude-desktop-mcpb-bundled-node-electron-runtime/>.
- Node.js `node:sqlite`: <https://nodejs.org/docs/latest-v24.x/api/sqlite.html> and <https://nodejs.org/docs/latest-v26.x/api/sqlite.html> (stability 1.2, release candidate since 24.15.0; without a flag since 22.13.0).
- SW-121's systems root and data directory: <https://github.com/mkatanski/storywarden/pull/90> (`bundledSystemsRoot` in `libs/core/src/config/systems-root.ts`).
- Drizzle and `node:sqlite`: <https://orm.drizzle.team/docs/connect-node-sqlite>; the driver itself in `drizzle-orm@1.0.0-rc.6` (`drizzle-orm/node-sqlite`, `drizzle-orm/node-sqlite/migrator`).
- better-sqlite3: <https://github.com/WiseLibs/better-sqlite3> (13.2.0, released 2026-11-14; `binding.gyp` builds with `NAPI_VERSION=10`, and the package ships `prebuilds/`).
- MCP specification 2025-11-25: tools, `listChanged`, content annotations and structured content, <https://modelcontextprotocol.io/specification/2025-11-25/server/tools>; `InitializeResult.instructions`, <https://modelcontextprotocol.io/specification/2025-11-25/schema>.
- Claude Code's MCP output limits, for comparison: <https://code.claude.com/docs/en/mcp>.
- Reports on Claude Desktop: <https://github.com/anthropics/claude-code/issues/23808> (`instructions`), <https://github.com/anthropics/claude-code/issues/50339> and <https://github.com/anthropics/claude-code/issues/88483> (`tools/list_changed`), <https://github.com/anthropics/claude-code/issues/22127> and <https://github.com/anthropics/claude-code/issues/53256> (how tool calls show).
