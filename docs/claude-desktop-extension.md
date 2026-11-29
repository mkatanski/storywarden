# Claude Desktop Extension

The result of the spike [SW-122](https://linear.app/indust-software/issue/SW-122/spike-run-the-mcp-server-as-a-one-click-claude-desktop-extension), checked on 2026-11-29: how the Storywarden MCP server can ship as a one-click Claude Desktop extension, what Claude Desktop gives it, and what the packaging issue, [SW-127](https://linear.app/indust-software/issue/SW-127/ship-storywarden-as-a-one-click-claude-desktop-extension-with-a-player), should build. Nothing here is in the repo's code yet: the throwaway extension was built outside the repo, from the current MCP server bundle.

The facts about Claude Desktop come from its public docs and from a read-only look at the installed app, Claude Desktop 7.37095.0 for macOS (built 2026-11-24). Its internals are not documented and change with its updates, so the owner's check in the app (the last section) confirms what matters.

## Short Version

- A Claude Desktop extension is an MCP Bundle (`.mcpb`): a zip with a `manifest.json` and the server's files. A Node server is declared as `"type": "node"` with `"command": "node"` and the entry as the first argument (`${__dirname}/server/main.js`). The player double-clicks the file to install it.
- Claude Desktop runs a Node extension on its own Node, the Node of its Electron 45.3.3: **Node 24.22.3**, not Node 26. It runs the entry inside an Electron utility process, in the folder `/`.
- Today's MCP server bundle runs there unchanged, `better-sqlite3` included: version 13 is a Node-API addon with prebuilt binaries for every platform in its npm package. This was checked on the same Electron build, in a utility process that carries stdio the way Claude Desktop's host does.
- Recommendation: move the database to `node:sqlite` before SW-127, so the extension carries no native code. Drizzle `1.0.0-rc.6` has a `node:sqlite` driver, and the repo's migrations, FTS5 search and nested transactions work on it under Node 24.22.3 and Node 26.13.0. If that work slips, SW-127 can ship `better-sqlite3`'s macOS and Windows prebuilds instead.
- `systems/` and the migrations travel as plain files next to the server bundle. The build already copies the migrations into `dist/migrations/`.
- Claude Desktop shows each tool call, with its arguments and its result, to the player. A hidden roll stays hidden only while the player leaves the call folded.
- Do not rely on server `instructions` or on `tools/list_changed` in Claude Desktop: public reports say its chat drops the first and ignores the second. SW-124 already lists every tool at all times. Storywarden's tool results stay well below known limits; the largest seen is 25 KB.

## How Claude Desktop Runs a Node Extension

**The bundle.** A `.mcpb` file is a zip archive with a `manifest.json` at its root. The manifest requires `manifest_version`, `name`, `version`, `description`, `author.name` and `server`. The spec's current version is `0.3`; version `0.4` adds only the `uv` Python runtime. The CLI, `@anthropic-ai/mcpb` 2.1.2, validates both, and Claude Desktop 7.37095.0 accepts manifests up to `0.4`.

**The server.** For Node, `server` holds `"type": "node"`, an `entry_point` and an `mcp_config` with `command`, `args`, `env` and optional `platform_overrides`. Desktop substitutes `${__dirname}` (the extension's folder), `${HOME}`, `${DESKTOP}`, `${DOCUMENTS}`, `${DOWNLOADS}`, `${/}` and `${user_config.<key>}` in them. `compatibility` can name the Desktop versions (`claude_desktop`), the `platforms` (`darwin`, `win32`) and the Node versions (`runtimes.node`) the extension needs.

**User configuration.** `user_config` declares fields of type `string`, `number`, `boolean`, `directory` or `file`, each with a `title`, `description`, `required`, `default`, and `multiple`, `sensitive` or `min` and `max` where they apply. Desktop builds a settings form from them and passes the values into `args` or `env`.

**Installing.** The player double-clicks the `.mcpb`, drags it onto the Claude window or onto Settings > Extensions, or picks it in Settings > Extensions > Advanced settings > Install Extension…. Desktop shows a preview and installs on confirmation, for that user only. The extension directory no longer accepts MCPB submissions, so a privately distributed `.mcpb` is the way to ship. Such an extension does not update itself; the player installs the newer file.

**Where it goes.** Desktop unpacks an extension into `~/Library/Application Support/Claude/Claude Extensions/<extension id>/` and keeps its settings in `Claude Extensions Settings/<extension id>.json` next to it. An update or a reinstall replaces the extension's folder.

**Which Node.** Desktop decides per Node extension, under the setting "Use built-in Node.js for MCP" (Settings > Extensions > Advanced settings), which is on unless the player turns it off:

- With the setting on, Desktop uses its built-in Node when the manifest names no `runtimes.node`, or when the built-in Node satisfies it.
- Otherwise it looks for a Node installed on the system that satisfies the range, and falls back to the built-in one when it finds none.
- Its compatibility check marks the extension incompatible when no system Node satisfies the range and the built-in Node does not either. A manifest that asks for `>=26` would therefore not install for players without Node 26.

**The built-in host.** The built-in Node runs the entry in an Electron utility process (the app's `Claude Helper (Plugin)`), through a host script in the app, `.vite/build/mcp-runtime/nodeHost.js`. The host:

- sets `process.argv` to `['node', <entry>, ...args]` and imports the entry as a file URL, so an ESM bundle loads and the entry check in `apps/mcp-server/src/main.ts` holds;
- carries stdin and stdout over a `MessagePort`, not pipes. Stdin never ends, so Desktop stops the server with `SIGTERM`, and the host then calls `process.exit(0)` at once: Nest's shutdown hooks do not run and the database connection is not closed. SQLite keeps the write-ahead log and the next open recovers it, so nothing committed is lost;
- refuses to start Node itself as a child process (`process.execPath` or `child_process.fork`), with an error that tells the player to turn the setting off;
- is forked with Electron's `allowLoadingUnsignedLibraries: true`, which is what lets an unsigned native addon, such as `better-sqlite3`'s prebuild, load into Anthropic's signed helper on macOS.

**The working directory** is `/`: Desktop passes `/` to a system Node, and a macOS app started from Finder runs in `/`, which its utility processes inherit. A relative path such as today's default data folder, `.codex-dm-data`, would resolve under `/`. [SW-121](https://linear.app/indust-software/issue/SW-121/one-user-level-data-directory-and-bundled-system-modules-for-every-app) replaces it with an absolute per-OS folder.

**Logs.** `~/Library/Logs/Claude/mcp.log` records which runtime Desktop chose for each server ("Using built-in Node.js for MCP server: …") and its connections. `~/Library/Logs/Claude/mcp-server-<name>.log` holds each server's own log, including its stderr.

## Answers

### The Extension Format

Covered in the section above. The throwaway manifest below is a complete working example for today's server.

### The Node Runtime

Claude Desktop 7.37095.0 ships Electron 45.3.3 (the `CFBundleVersion` of its `Electron Framework.framework`). Electron 45.3.3 embeds Node 24.22.3, with module ABI 150 and Node-API 10; the framework binary itself names `node-v24.22.3-headers`. A third-party report from 2026-11-09 saw Node 24.22.0 on Electron 44.9.3, so Desktop moves to a new Electron major within weeks.

The repo requires Node 26 (`engines` in `package.json`), but the MCP server bundle runs on Node 24.22.3 today. The check ran on the npm build of Electron 45.3.3, which carries the same Node and the same two SQLite versions as Desktop's framework; only Desktop's Electron fuses differ, and they turn off running it as plain Node. It ran both as plain Node (`ELECTRON_RUN_AS_NODE=1`) and inside a utility process with a host that does what Desktop's does.

So the MCP server bundle has to keep running on Desktop's Node, 24 today, while the TUI stays on Node 26. The manifest must not ask for Node 26, and CI has to catch code that needs Node 26 in what the server runs.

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
- Drizzle's `migrate` from `drizzle-orm/node-sqlite/migrator` applies the repo's four migrations, including the FTS5 tables of the baseline;
- query-builder inserts with `onConflictDoNothing`, selects and updates work, and `run()` returns `{ changes, lastInsertRowid }`;
- Drizzle's nested `transaction` rolls the inner level back to its savepoint and commits the outer one;
- a small helper on `BEGIN`, `SAVEPOINT`, `RELEASE` and `ROLLBACK TO` gives the same nesting on the raw connection;
- FTS5 `MATCH` works; a malformed term throws `code: 'ERR_SQLITE_ERROR'`, `errcode: 1`, message `unterminated string`;
- no process warnings.

Drizzle's node:sqlite driver is the same synchronous `SQLiteAsyncDatabase<'sync', …>` family as its better-sqlite3 driver, so the repositories' query-builder code stays as it is. What the move touches:

- `libs/core/src/database/`: `GameDb`, which extends better-sqlite3's `Database`; `createDatabase`; `runInTransaction` and `DrizzleTransactionRunner`, which use better-sqlite3's `db.transaction(work)()`; the migration runner, which uses `db.pragma(...)` and `db.transaction(...).deferred()`; `DrizzleDb`, which is typed as `BetterSQLite3Database`; and the `RunResult` type.
- `libs/rules/src/infrastructure/persistence/drizzle-rules-repository/fts-query.ts`, which recognises better-sqlite3's `SQLITE_ERROR` code, and `pack-indexing.ts`, which describes better-sqlite3's parameter binding.
- The test helpers in `libs/core/src/testing/`: `traced-databases.ts` records statements through better-sqlite3's `verbose` option, which node:sqlite lacks (its `diagnostics_channel` trace can replace it); `legacy-databases.ts` uses `db.transaction`.
- Value types: node:sqlite returns integers as numbers unless `readBigInts` is set, and blobs as `Uint8Array`. `docs/architecture/design.md` notes that a raw `sql` select field comes back as a `bigint` today.
- The dependencies `better-sqlite3` and `@types/better-sqlite3`, the apps' `package.json` files and the MCP server's rolldown `external` list, and the docs that name better-sqlite3 (`docs/architecture/design.md`, `docs/testing.md`, the `storywarden-architecture` and `nestjs` skills).

**Recommendation: move to `node:sqlite`.** The extension then is one pure-JavaScript bundle for every platform, with nothing to sign, nothing per platform to collect and test, and no reliance on how Desktop forks its helper. The TUI gains too: installing it no longer involves a native module. The move needs no Desktop and can be proven entirely by the existing specs. If it slips, `better-sqlite3` 13 is a working fallback for SW-127: copy the four Desktop prebuilds with its `lib/` and `package.json` into the bundle's `node_modules/`, as the throwaway does.

### `systems/` and the Migrations

- **Migrations.** `copyMigrations` in `tools/build/app-bundle.ts` already emits each `migration.sql` into `dist/migrations/<migration>/`, and the runner finds them next to the bundle through `import.meta.url`. In the extension they sit at `server/migrations/`, next to `server/main.js`. A fresh database under the packed server got all four migrations, with `/` as the working directory.
- **System modules.** The bundle carries `systems/<system-id>/<version>/` without `examples/`, which are authoring-only. The throwaway passes `--systems-root ${__dirname}/systems`; after SW-121 the server finds the folder from its own location (`../systems/` from `server/main.js`), so the manifest needs no path.
- **Nothing writes into the extension folder.** Desktop replaces it on every update and reinstall, so campaign data lives in the user data directory of SW-121. The throwaway breaks this rule on purpose: its seeded database sits inside the bundle.
- **Size.** The throwaway packs to 9.2 MB (20.5 MB unpacked, 118 files): the server bundle 3.2 MB, the system modules 0.2 MB, and `better-sqlite3`'s eight prebuilds 16.5 MB. With `node:sqlite` and the Codex SDK gone, about 3.5 MB unpacked remains.
- **The Codex SDK.** Today's bundle imports `@openai/codex-sdk` at load time, because `PlayModule` brings the Codex adapter, so the extension has to carry the SDK's JavaScript (92 KB). The server never starts Codex, so the Codex binary is not needed. The Codex removal drops this.

### What Claude Desktop Shows of Tool Calls

The server answers every call with the result twice: as JSON text content and as `structuredContent`. A hidden check's result carries the roll, because the GM needs it to narrate.

Claude Desktop shows each tool call in the chat as a block that the player can fold and unfold, and unfolded it shows the arguments and the result. Public reports describe the block ("Used … integration") and its folding ([anthropics/claude-code#22127](https://github.com/anthropics/claude-code/issues/22127), [#53256](https://github.com/anthropics/claude-code/issues/53256)); the owner's check confirms it on the current version.

So in Claude Desktop a hidden roll is hidden by convention only, as `CLAUDE.md` says for MCP mode. MCP lets a content block carry `annotations.audience: ["assistant"]`; whether Desktop hides such content is unknown and worth one test when SW-125 shapes the results of hidden mechanics.

### `instructions`, `tools/list_changed` and Long Results

- **`instructions`.** The MCP spec says a client MAY add a server's `instructions` to the system prompt. A public report says Claude Desktop's chat drops them ([#23808](https://github.com/anthropics/claude-code/issues/23808), closed 2026-06-05; a comment from 2026-08-10 says it still happens on Desktop). Desktop's code reads `instructions` for some kinds of server, but the chat's path could not be confirmed, and today's server sends none. Recommendation: send a short `instructions` text, which Claude Code and other clients use, but put everything the GM must know into tool results, such as the brief of SW-125, as "MCP mode is tools only" in `CLAUDE.md` asks.
- **`tools/list_changed`.** Claude Desktop does not act on it ([#50339](https://github.com/anthropics/claude-code/issues/50339), closed as not planned; [#88483](https://github.com/anthropics/claude-code/issues/88483), open, for Desktop's code sessions). SW-124's decision, to list the session tools always and answer with a clear error while no session is open, is the one that works. The MCP SDK advertises `tools.listChanged: true` by default, which does no harm.
- **Long results.** Claude Desktop documents no limit for its chat. Claude Code, for comparison, accepts 25,000 tokens and saves text results longer than 50,000 characters to a file. Measured on the seeded session: `search_compendium` for all 23 spells returns 24,761 characters, and `build_play_rules_bundle` for the Fighter 8,023. `tools/list` is 160 KB, 124 KB of it output schemas; the names, descriptions and input schemas a model works from are about 35 KB. Keep results bounded as the rules recipes do today.

## The Throwaway Extension

Built outside the repo, in the session's scratchpad: `sw-122-extension/bundle/` is the unpacked extension and `sw-122-extension/storywarden-spike.mcpb` the packed one. It serves the tools of one seeded `dnd5e-basic` session from a database inside the extension folder, and needs no configuration.

```
storywarden-spike.mcpb
├── manifest.json
├── server/
│   ├── main.js                 # apps/mcp-server/dist/main.js
│   └── migrations/             # apps/mcp-server/dist/migrations/
├── systems/                    # systems/, without examples/
├── node_modules/
│   ├── better-sqlite3/         # package.json, lib/, prebuilds/
│   └── @openai/codex-sdk/      # package.json, dist/
└── spike-data/
    ├── codex-dm.sqlite         # migrated, one campaign and one open session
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
    "url": "https://github.com/mkatanski/ttrpg"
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
        "${__dirname}/spike-data/codex-dm.sqlite",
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

It names no `runtimes.node`, so Desktop runs it on its built-in Node.

To build it again, from the repo root, into an empty folder `bundle/` that holds the manifest above:

1. `npx nx run @storywarden/mcp-server:build`.
2. Copy `apps/mcp-server/dist/main.js` and `apps/mcp-server/dist/migrations/` into `bundle/server/`, `systems/` without `examples/` into `bundle/systems/`, `package.json`, `LICENSE`, `lib/` and `prebuilds/` of `node_modules/better-sqlite3` into `bundle/node_modules/better-sqlite3/`, and `package.json` and `dist/` of `node_modules/@openai/codex-sdk` into `bundle/node_modules/@openai/codex-sdk/`.
3. Run `node bundle/server/main.js` with the manifest's arguments, `${__dirname}` replaced by the path of `bundle/`. It migrates `bundle/spike-data/codex-dm.sqlite` and stops with `Missing campaign: spike-campaign`.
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

| Check                                                                                                                    | Runtime                                       | Result                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `mcpb validate`, `mcpb pack`, `mcpb info`                                                                                | CLI 2.1.2                                     | Valid; 9.2 MB, 118 files; "Not signed"                                                       |
| The packed file, unpacked with `mcpb unpack`, started as Desktop starts a system Node: the manifest's arguments, cwd `/` | Node 26.13.0                                  | Handshake in 290 ms; `tools/list` returns 56 tools; `get_scene_state` returns the camp scene |
| The same, on Electron's Node                                                                                             | Electron 45.3.3 as Node 24.22.3               | 56 tools; `get_scene_state` succeeds                                                         |
| The packed file in a utility process, with a host that does what `nodeHost.js` does (argv, stdio over a `MessagePort`)   | Electron 45.3.3 utility process, Node 24.22.3 | `initialize` in 565 ms; 56 tools; `roll_dice` with `1d20` and seed 7 returns 13              |
| After `SIGTERM` in the utility process                                                                                   | Electron 45.3.3                               | The process exits at once; `codex-dm.sqlite-wal` and `-shm` stay behind, as described above  |

## Recommendation for SW-127

1. **Prerequisites.** SW-121 (the per-OS data directory and the systems root found from the bundle), SW-124 (host mode: the server starts with no arguments), the move to `node:sqlite` (see Follow-ups in the pull request), and ideally the Codex removal, which takes `@openai/codex-sdk` out of the bundle.
2. **An Nx target on the MCP server** that builds the bundle, assembles the extension folder (the manifest with the version from `package.json`, `server/main.js`, `server/migrations/`, `systems/` without `examples/`, an icon), and runs `mcpb validate` and `mcpb pack` with `@anthropic-ai/mcpb` pinned as a dev dependency. CI keeps the `.mcpb` as an artifact.
3. **The manifest:** `manifest_version` `0.3`; `server.type` `node`; `args` only `["${__dirname}/server/main.js"]`; `compatibility.platforms` `["darwin", "win32"]`; `compatibility.runtimes.node` `">=24.0.0"`, which keeps the built-in Node in use and, with the setting off, makes Desktop pass over a system Node older than 24 and fall back to the built-in one; no `user_config` in the first release, so installing takes one click; `display_name`, `long_description` and a 512×512 PNG `icon`; `license` once SW-31 settles it.
4. **Node 24 in CI.** Set the MCP server bundle's syntax target to Node 24 (rolldown's `target`) and run the stdio end-to-end spec, or at least a `tools/list` smoke run, on Node 24, the major of Desktop's Electron. Recheck Desktop's Electron version at each release.
5. **Shutdown.** Close the database connection in a synchronous `process.on('exit')` handler, so a `SIGTERM` from Desktop's host leaves no open connection behind. SW-124 rewrites the entry and can take this.
6. **Never spawn Node.** The server must not start `process.execPath` or `child_process.fork`; Desktop's built-in host refuses both.
7. **Distribution.** Attach the `.mcpb` to a GitHub release; the player guide says to download it, double-click it and install newer files the same way. Signing with `mcpb sign` is optional; the owner's check records what Desktop shows for an unsigned bundle.
8. **Windows.** The same bundle should run there (same Electron, the `win32` prebuilds if `better-sqlite3` stays). Nobody has checked it yet.

## Risks

- Desktop's runtime choice, its utility-process host and the unsigned-library flag are undocumented, and any Desktop update can change them. Desktop moved from Electron 44 to 45 in about two weeks.
- The built-in Node is 24 while the repo moves on with Node 26. A Node-26-only API in code the server runs would break the extension only at run time, which is why CI has to run the bundle on Node 24.
- `node:sqlite` is a release candidate, not stable, in Node 24 and 26.
- Hidden rolls are visible to a player who unfolds the tool call.
- Desktop may ask the player to approve each of the 56 tools on first use, which would interrupt play. The MCP tool annotations (`readOnlyHint`, `destructiveHint`) may change that; the owner's check records the behaviour.
- A Team or Enterprise organisation can turn extensions off.
- Desktop stops the server without letting it close the database.

## Owner's Check in Claude Desktop

Agents cannot click through Claude Desktop, so the owner runs this check on macOS (SW-122, "Decided"). It is the same checklist as in the pull request.

The file: `storywarden-spike.mcpb` (9.2 MB, unsigned), in the spike session's scratchpad under `sw-122-extension/`; the pull request names its full path. A reboot can clear the scratchpad, so copy the file to `~/Downloads/` first, or build it again with the steps above.

1. Open Claude Desktop, signed in. In Settings > Extensions > Advanced settings, note whether "Use built-in Node.js for MCP" is on (the default) and which Node versions the page shows; the built-in one should be 24.22.x.
2. Double-click `storywarden-spike.mcpb`, or drag it onto Settings > Extensions. The preview should show "Storywarden (SW-122 spike)" 0.0.1 by Storywarden. Note any warning about the unsigned bundle. Install and confirm; there are no settings to fill in.
3. In Settings > Extensions the extension is listed and enabled, with no error.
4. In Terminal, `grep -i -A3 storywarden ~/Library/Logs/Claude/mcp.log | tail -30` should show "Using UtilityProcess for extension …" and "Using built-in Node.js for MCP server: …" (or "Using system Node.js …" with the setting off), and no error. `ls ~/Library/Logs/Claude/ | grep mcp-server` names the server's own log; it should contain `codex-dm MCP server running on stdio` and no stack trace.
5. In a new chat, open the "+" menu, then Connectors: the extension is there, with 56 tools (`roll_dice`, `lookup_rules`, …).
6. Ask: "Use the Storywarden roll_dice tool with notation 1d20 and seed 7, then tell me the total." The total is 13. Note whether Desktop asks for permission first (and whether "Always allow" covers later calls), whether the call shows folded or open, and whether, unfolded, it shows the arguments and the raw result `{"notation":"1d20","rolls":[13],"modifier":0,"total":13}`. A player would see a hidden roll the same way. Take a screenshot.
7. Ask: "Call get_scene_state." The scene is "At Camp".
8. Ask: "Call search_compendium with kind spell and tell me how many spells came back." The answer is 23, from a 24,761-character result. Note whether Desktop shows the result whole, cuts it, or stores it elsewhere.
9. Quit Claude Desktop fully and open it again: the extension starts again, and `mcp.log` shows a new start.
10. Optional: turn "Use built-in Node.js for MCP" off and repeat steps 3 to 6. Desktop should log "Using system Node.js 26.x" and the server should start the same way. Turn the setting back on afterwards.
11. Uninstall the extension in Settings > Extensions. That deletes its folder, the seeded database with it.
12. Report each step as passed or failed, the Node versions from step 1, the permission behaviour and the screenshot from step 6, and what step 8 showed. If the server did not start, attach the Storywarden lines of `mcp.log` and the server's own log.

## Sources

- MCP Bundles: the repository and spec, <https://github.com/modelcontextprotocol/mcpb>, <https://github.com/modelcontextprotocol/mcpb/blob/main/MANIFEST.md> (spec 0.3, updated 2025-12-02) and <https://github.com/modelcontextprotocol/mcpb/blob/main/CLI.md>; the CLI, <https://www.npmjs.com/package/@anthropic-ai/mcpb> (2.1.2, whose `LATEST_MANIFEST_VERSION` is `0.4`).
- Claude docs: "Build a desktop extension with MCPB", <https://claude.com/docs/connectors/building/mcpb>; "Add a connector that isn't in the directory", <https://claude.com/docs/connectors/custom/add-unlisted>; "Getting Started with Local MCP Servers on Claude Desktop", <https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop>; "Desktop Extensions", <https://www.anthropic.com/engineering/desktop-extensions>.
- Claude Desktop 7.37095.0 for macOS, read-only: `Contents/Frameworks/Electron Framework.framework` (Info.plist and binary strings) and `Contents/Resources/app.asar` (the runtime choice, `mcp-runtime/nodeHost.js`, the log and extension paths).
- Electron 45.3.3: <https://releases.electronjs.org/release/v45.3.3> (Node 24.22.3). A third-party look at Desktop's built-in Node on Electron 44.9.3: <https://dev.classmethod.jp/articles/claude-desktop-mcpb-bundled-node-electron-runtime/>.
- Node.js `node:sqlite`: <https://nodejs.org/docs/latest-v24.x/api/sqlite.html> and <https://nodejs.org/docs/latest-v26.x/api/sqlite.html> (stability 1.2, release candidate).
- Drizzle and `node:sqlite`: <https://orm.drizzle.team/docs/connect-node-sqlite>; the driver itself in `drizzle-orm@1.0.0-rc.6` (`drizzle-orm/node-sqlite`, `drizzle-orm/node-sqlite/migrator`).
- better-sqlite3: <https://github.com/WiseLibs/better-sqlite3> (13.2.0, released 2026-11-14; `binding.gyp` builds with `NAPI_VERSION=10`, and the package ships `prebuilds/`).
- MCP specification 2025-11-25: tools, `listChanged`, content annotations and structured content, <https://modelcontextprotocol.io/specification/2025-11-25/server/tools>; `InitializeResult.instructions`, <https://modelcontextprotocol.io/specification/2025-11-25/schema>.
- Claude Code's MCP output limits, for comparison: <https://code.claude.com/docs/en/mcp>.
- Reports on Claude Desktop: <https://github.com/anthropics/claude-code/issues/23808> (`instructions`), <https://github.com/anthropics/claude-code/issues/50339> and <https://github.com/anthropics/claude-code/issues/88483> (`tools/list_changed`), <https://github.com/anthropics/claude-code/issues/22127> and <https://github.com/anthropics/claude-code/issues/53256> (how tool calls show).
