# Change impact

Which specs and docs each kind of change must keep green. Read it before you finish a change:
find every heading that matches what you touched, run the specs it lists
(`npx nx test @storywarden/<project> -- <path relative to the project>`; e2e specs with
`npx nx e2e @storywarden/mcp-server-e2e -- <path>`), then run the full verification set in
`CLAUDE.md`. A change that matches several headings needs all of their lists.

## Contents

- App root modules, the facade, play's providers, `PlayModule`, core modules
- A campaigns command, query, handler, aggregate, port or adapter
- A characters command, query, handler, aggregate, service, port or adapter
- A combat or checks command, query, handler, aggregate, port or adapter
- Narrative state
- Rules lookups
- Event log and audit
- Prompt or policy loading
- MCP tools, the decorator, the registry, the MCP SDK
- The AI runtime port, its config or an adapter
- The Drizzle schema, migrations, the transaction runner, the query helpers
- Module authoring contracts
- A system module under `systems/`
- A plugin, the advancement provider contract or the provider registry
- Projects and import rules
- The toolchain
- The Claude Desktop extension
- Where an app finds its data directory and system modules
- How the TUI reads its settings
- How an app's entry tells that it runs as the program
- Any text or file name in the tree
- Docs that change with the code

## App root modules, the facade, play's providers, `PlayModule`, core modules

- `libs/play/src/play.module.spec.ts`, `libs/core/src/{config,database,ai,ai-providers}/*.module.spec.ts` and
  every context's module spec, `libs/{audit,rules,characters,combat,checks,campaigns,narrative,game-systems}/src/*.module.spec.ts`
- `libs/play/src/application/tool-server/tool-providers.spec.ts` and `tool-registries.spec.ts`,
  and `libs/play/src/application/live-session/session-startup.spec.ts`
- `libs/play/src/application/live-session/*.spec.ts` and the specs of play's handlers,
  `libs/play/src/application/{commands,queries}/*.spec.ts`
- `libs/play/src/application/storywarden/storywarden.service.spec.ts`
- `libs/play/src/application/live-session/gm/*.spec.ts` and `libs/play/src/domain/*.spec.ts`
- For the GM's turn, opening and wrap-up operations, the turn in progress or implicit turns:
  `libs/play/src/application/live-session/lifecycle-and-turns.spec.ts`,
  `live-session-runtimes.spec.ts`,
  `libs/play/src/application/commands/close-abandoned-progress.handler.spec.ts` (what an earlier
  process left in progress, closed when the session opens again),
  `libs/play/src/application/tool-server/gm-tool-registries.spec.ts`,
  `tool-providers.turn-events.spec.ts`, the internal GM's compositions'
  `libs/play/src/application/commands/{play-turn,narrate-opening,wrap-up-session}.handler.spec.ts`
  (its tool calls in the begun turn, or in an implicit turn during the opening and wrap-up),
  `apps/mcp-server-e2e/src/golden-session.spec.ts`, and design doc 7.6
- `apps/tui/src/tui.module.spec.ts` and `apps/tui/src/controller/*.spec.ts`
- `apps/mcp-server/src/mcp-server.module.spec.ts` (its root module imports `PlayModule`) and
  `apps/mcp-server-e2e/src/golden-session.spec.ts`
- For what an app or `PlayModule` imports: `apps/mcp-server-e2e/src/bundle-contents.spec.ts`, which
  fails when a module of core's `/ai-providers` or an AI provider SDK reaches the MCP server's
  bundle (only `AiModule`, from core's and play's `/ai-providers`, brings them in)

## A campaigns command, query, handler, aggregate, port or adapter

Includes `CampaignsModule`.

- `libs/campaigns/src/**/*.spec.ts`, including `campaigns.module.spec.ts`
- `libs/play/src/application/live-session/*.spec.ts`, `libs/play/src/application/commands/*.spec.ts`,
  `libs/play/src/application/storywarden/storywarden.service.spec.ts` and
  `libs/play/src/play.module.spec.ts`
- `libs/play/src/presenters/mcp/*.spec.ts` (the host tools create, list and choose campaigns and
  start their sessions through campaigns' commands and queries),
  `apps/mcp-server/src/host-session.*.spec.ts` and `apps/tui/src/controller/*.spec.ts`

## A characters command, query, handler, aggregate, service, port or adapter

Includes `CharactersModule`.

- `libs/characters/src/**/*.spec.ts`, including `characters.module.spec.ts`
- `libs/game-systems/src/bundled-systems/characters/*.spec.ts` (characters on real system
  modules) and `libs/game-systems/src/bundled-systems/srd5e-basic/*.spec.ts`
- `libs/play/src/application/characters/*.spec.ts`, `libs/play/src/application/live-session/*.spec.ts`,
  `libs/play/src/application/module-examples/runner*.spec.ts` (the example harness dispatches the
  resource, effect and recovery commands), `libs/play/src/presenters/mcp/host-character.tools.spec.ts`
  (the MCP host tools for characters and templates) and `libs/play/src/play.module.spec.ts`
- the module specs of the libraries that import `CharactersModule`,
  `libs/{combat,checks,campaigns,narrative}/src/*.module.spec.ts`
- For a scope check (`CharacterScope`, `EncounterEntityScope`, `RuntimeSubjectScope`,
  `RuntimeSubjectSheets`): `libs/checks/src/**/*.spec.ts`,
  `libs/combat/src/application/commands/combat-commands.rejections.spec.ts`,
  `libs/narrative/src/application/narrative-ref-resolver.spec.ts`, and the scope table in design
  doc 5.8 and `docs/architecture/invariants.md`
- For the removal of an encounter entity or the `CombatantRemoval` port:
  `libs/play/src/context-ports.module.spec.ts`, which drives it through characters and combat

## A combat or checks command, query, handler, aggregate, port or adapter

Includes `CombatModule` and `ChecksModule`.

- `libs/combat/src/**/*.spec.ts` and `libs/checks/src/**/*.spec.ts`, including their module specs
- `libs/game-systems/src/bundled-systems/srd5e-basic/runtime-mechanics.spec.ts` and
  `libs/play/src/application/module-examples/runner*.spec.ts`
- `libs/play/src/play.module.spec.ts`, `libs/play/src/application/tool-server/tool-registries.spec.ts`
  and `libs/play/src/application/live-session/*.spec.ts`
- For `CombatSessionEncounters` or the encounter read model: the encounter entity specs in
  `libs/characters/src/application/commands/encounter-entity-commands.spec.ts` and
  `libs/play/src/application/live-session/runtime-state.spec.ts`
- For combat's event store or read model: the replay specs in
  `libs/combat/src/infrastructure/persistence/` and `apps/mcp-server-e2e/src/golden-session.spec.ts`
- For `CombatantRemover`: `libs/play/src/context-ports.module.spec.ts`, which drives an entity's
  removal through characters and combat
- For `ProgressionSideEffects`, effect expiry or `RuntimeSubjectScope.listActive`:
  `libs/combat/src/application/commands/progression-side-effects.spec.ts` and
  `libs/play/src/application/tool-server/tool-registries.effect-expiry.spec.ts`, whose characters'
  and encounter entities' effects count down as time and rounds pass on `reference-adventure`

## Narrative state

A narrative command, query, handler, aggregate, port or adapter, or `NarrativeModule`.

- `libs/narrative/src/**/*.spec.ts`, including `narrative.module.spec.ts` and
  `presenters/mcp/narrative-state.tools.spec.ts`
- `libs/play/src/application/live-session/*.spec.ts` and `libs/play/src/play.module.spec.ts`

## Rules lookups

- `libs/rules/src/infrastructure/persistence/drizzle-rules.repository.spec.ts`,
  `libs/rules/src/application/**/*.spec.ts` and `libs/rules/src/rules.module.spec.ts`
- `libs/play/src/application/live-session/*.spec.ts`

## Event log and audit

Includes any handler's append: its visibility or its turn.

- `libs/audit/src/infrastructure/persistence/drizzle-event-log.repository.spec.ts` and
  `libs/audit/src/audit.module.spec.ts`
- For what the event log refuses (a turn or a session that has ended, `settlesFailedTurn`):
  `libs/audit/src/domain/turn-writes.spec.ts`,
  `libs/audit/src/infrastructure/persistence/drizzle-event-log.repository.concurrency.spec.ts`
  (another process ends the turn or the session while an append waits),
  `libs/narrative/src/application/commands/record-narrative-influence.handler.spec.ts` (the pending
  influence's check), `libs/narrative/src/application/narrative-influence.service.spec.ts` (the
  drain, which settles a failed turn), and
  `libs/play/src/application/tool-server/gm-tool-registries.ended-turn.spec.ts` (a live session's
  next tool call after another process abandoned its turn or ended its session)
- `libs/audit/src/domain/owner-audit.spec.ts` and `libs/audit/src/application/**/*.spec.ts`
- `libs/play/src/application/live-session/*.spec.ts`
- `libs/play/src/application/tool-server/tool-providers.turn-events.spec.ts` (every tool's events
  carry the GM turn; outside a turn only the read-only rules lookup logs, with no turn),
  `gm-tool-registries.spec.ts` (an external GM's calls of tools that write run in a begun or
  implicit turn, read-only calls open none),
  `libs/play/src/presenters/mcp/host-tool-registries.spec.ts` and
  `apps/mcp-server/src/host-session.turns.spec.ts` (the MCP server's session tools write in an
  implicit turn), and `apps/mcp-server-e2e/src/host-mode.spec.ts`
- `apps/tui/src/presenters/audit.spec.ts` (how `/audit` and `/explain-turn` print the entries,
  each with its turn id), `libs/play/src/presenters/mcp/host-owner.tools.spec.ts` (the owner's
  audit and turn explanation over MCP) and `apps/mcp-server-e2e/src/golden-session.spec.ts`

## Prompt or policy loading

- `libs/campaigns/src/infrastructure/campaign-policy.loader.spec.ts` and
  `libs/campaigns/src/application/commands/policy-commands.spec.ts`
- For the locale rule (`localeSchema`): `libs/shared/src/domain/locale.spec.ts`
- `libs/play/src/presenters/mcp/host-owner.tools.spec.ts` (the owner's policy tools over MCP)
- `libs/play/src/infrastructure/prompt-bundle.loader.spec.ts`
- `libs/play/src/application/live-session/gm/gm-input.spec.ts`
- For the engine's GM contract (`buildGmContract`) or the standing instructions:
  `libs/play/src/application/live-session/gm/instructions.spec.ts`, `gm-session.spec.ts` and
  `gm-brief.spec.ts`, `libs/play/src/application/live-session/campaign-and-policy.spec.ts` (a
  campaign override of `gm_contract.md`) and `libs/play/src/presenters/mcp/host-session.tools.spec.ts`
  (what `open_session` hands an MCP client's model). They pin the rule that the policy outranks
  text replayed from the session word for word (`POLICY_PRECEDENCE_RULE` in
  `libs/play/src/testing/gm-contract.ts`); reword the contract and the constant together

## MCP tools, the decorator, the registry, the MCP SDK

A tool schema or class, `@Tool`, the tool registry, or an update of `@modelcontextprotocol/sdk`.

- `apps/mcp-server/src/*.spec.ts`: `server.spec.ts` (the registration loop),
  `mcp-server.module.spec.ts` and the specs of an opened session, `host-session.*.spec.ts`
- `apps/mcp-server-e2e/src/mcp-stdio.spec.ts` with the `tools/list` snapshot in
  `apps/mcp-server-e2e/src/__snapshots__/tools-list.json` (update with `-u`, review the diff)
- `libs/play/src/application/tool-server/tool-providers.spec.ts` (the order of all 57 tools, the
  56 without a turn context, and the 14 read-only ones) and `tool-providers.turn-events.spec.ts`
  (every tool called in one GM turn, each event in that turn; every read-only tool called outside
  a turn, changing no row but the event log)
- For a tool's `readOnly` or `destructive` flag:
  `libs/play/src/application/tool-server/gm-tool-registries.spec.ts` (a read-only call outside a
  turn opens none), `apps/mcp-server/src/server.spec.ts` (`readOnlyHint` and
  `destructiveHint`) and `libs/play/src/presenters/mcp/host-tool-registries.spec.ts` (the
  destructive tools)
- For a tool's `hidesResult`: the tool class's spec (`checks.tools.spec.ts` for the checks) and
  `apps/mcp-server/src/server.spec.ts` (a hidden result's text marked for the model only)
- `libs/<lib>/src/presenters/mcp/<area>.tools.spec.ts` for each tool class you change
- For play's host tools, `HostConnection` or `HostToolRegistries`: `libs/play/src/presenters/mcp/*.spec.ts`
  (`host-tool-registries.spec.ts` pins the 31 host tools' order, read-only flags and destructive ones, and checks no
  host tool runs through the GM's wrapper),
  `libs/play/src/application/commands/open-external-gm-session.handler.spec.ts`,
  `apps/mcp-server/src/*.spec.ts`, `apps/mcp-server-e2e/src/host-mode.spec.ts` and
  `golden-session.spec.ts`, and design doc 6.5
- For the GM protocol (`gm-protocol.ts`), `open_session`'s result or the session brief
  (`GetGmSessionBriefQuery`): `host-session.tools.spec.ts`,
  `libs/play/src/application/queries/get-gm-session-brief.handler.spec.ts`, the golden session,
  and the protocol's description in design doc 6.5, `docs/playing-in-claude-desktop.md` and
  `docs/current-state.md`
- `libs/core/src/mcp/tool-registry.spec.ts`, `tool.decorator.spec.ts` and `tool-contract.spec.ts`
- `libs/core/src/ai-providers/adapters/{openai,claude}/*.spec.ts`, which send the tools' schemas
  to the APIs
- For an update of `zod`: the SDK turns the tools' schemas into JSON Schema with zod's own
  `toJSONSchema`, so a zod minor release can change the `tools/list` snapshot (zod 4.5 writes a
  union of bare types, such as `z.string().nullable()`, as `"type": ["string", "null"]` instead
  of an `anyOf`, while `z.string().min(1).nullable()` keeps its `anyOf`); read zod's release
  notes first, then regenerate the snapshot and explain its diff.
  `libs/core/src/ai/json-schema.spec.ts` pins zod's `toJSONSchema` output too. The specs that pin
  zod's messages: `libs/characters/src/infrastructure/persistence/drizzle-*.repository.spec.ts`,
  `libs/rules/src/infrastructure/persistence/drizzle-rules.repository.spec.ts`,
  `libs/combat/src/domain/progression-record.types.spec.ts`,
  `libs/game-systems/src/infrastructure/system-module.loader.manifest.spec.ts` and
  `libs/core/src/mcp/parse-error-message.spec.ts`
- For an update of `zod`, `openai` or `@anthropic-ai/sdk`: no committed spec pins the schemas the
  OpenAI and Claude adapters build for the real tools, or which tools go strict to OpenAI (34 of
  the 57 today); the adapters' specs use sample tools. Before and after the update, dump for each
  tool `toJsonSchema(input)`, `toOpenAiSchema(input)` with its `strict` flag and the Claude
  `input_schema`, and the campaign draft's output schemas, then compare the two dumps (SW-153 did
  it with a throwaway spec in play over the tool table)
- design doc section 6

## The AI runtime port, its config or an adapter

Includes an update of the `openai` SDK or `@anthropic-ai/sdk`.

- `libs/core/src/{ai,ai-providers}/**/*.spec.ts`, including `structured-output.spec.ts` (the
  port's `StructuredOutputError`) and `ai-providers/ai.module.spec.ts` (the message without
  `STORYWARDEN_PROVIDER`), `libs/core/src/testing/scripted-agent-runtime.spec.ts`, and
  `libs/core/src/config/env.spec.ts` for a config or env reader;
  `libs/core/src/ai-providers/adapters/openai/openai-reasoning-effort.spec.ts` and
  `adapters/claude/claude-effort.spec.ts` fail type checking when an SDK update adds or removes an
  effort level, and
  `adapters/claude/claude-client.spec.ts` runs the real Anthropic SDK client on a fake `fetch`
- `apps/mcp-server-e2e/src/bundle-contents.spec.ts`: no module of `libs/core/src/ai-providers/`
  and no provider SDK in the MCP server's bundle. Keep SDK imports out of `libs/core/src/ai/`,
  config readers included: every app reads it
- `libs/play/src/application/live-session/gm/*.spec.ts`, and
  `libs/play/src/application/live-session/lifecycle-and-turns.spec.ts` (an empty reply fails the
  turn)
- `libs/play/src/application/studio/*.spec.ts`, and the campaign draft handlers' specs,
  `libs/play/src/application/commands/{draft-campaign,submit-campaign-draft}.handler.spec.ts`
- `apps/tui/src/tui.module.spec.ts` (the TUI refuses to start without a provider) and
  `libs/play/src/play.module.spec.ts`
- `docs/architecture/ai-adapters.md`, and for a provider or an environment variable
  `docs/billing-and-auth.md`, `docs/configuration.md` and `.env.example`

## The Drizzle schema, migrations, the transaction runner, the query helpers

Includes the migration runner and the connection on node:sqlite (`createDatabase`,
`runInTransaction`).

- `libs/core/src/database/*.spec.ts`, including `migrations.spec.ts` (each migration after the
  baseline on rows), and `libs/core/src/database/schema/schema.spec.ts` (the schema against the
  migrations and the newest snapshot)
- `libs/campaigns/src/infrastructure/persistence/migrations-and-schema.spec.ts`
- `apps/mcp-server-e2e/src/legacy-database.spec.ts` and `golden-session.spec.ts`
- Review every generated migration; write by hand one that rebuilds a table with a `DEFERRABLE`
  foreign key or touches an FTS5 table (`persistence.md`, design doc 8.3)

## Module authoring contracts

- `libs/game-systems/src/application/authoring/module-check*.spec.ts`,
  `libs/game-systems/src/application/queries/*.spec.ts`, `apps/module-check/src/main.spec.ts`
  and `apps/module-check/src/module-check.module.spec.ts`
- `libs/game-systems/src/infrastructure/system-module.loader*.spec.ts`
- `libs/play/src/application/module-examples/runner*.spec.ts`

## A system module under `systems/`

- `npm run module:check` (or `npm run module:check -- <system-id>@<version>`)
- `libs/game-systems/src/bundled-systems/**/*.spec.ts` for `srd5e-basic`, and
  `libs/play/src/application/module-examples/runner*.spec.ts`
- The module's own `README.md` and `systems/README.md` when the format or the bundled set changes
- For a module's license or attribution: `systems/README.md` ("Licenses"), which says which module
  is under which license; a module with material under another license keeps that `LICENSE` and
  notice in its version folder. `libs/game-systems/src/bundled-systems/srd5e-basic/module-manifest.spec.ts`
  pins the 5e module's `LICENSE` byte for byte (the SHA-256 of the CC BY 4.0 legal code) and the
  SRD 5.2.1 attribution, word for word, as the first paragraph of its `README.md`;
  `apps/mcp-server-e2e/src/claude-desktop-extension.spec.ts` checks that every module folder with
  a `LICENSE` reaches the extension with that `LICENSE` and its `README.md` unchanged

## A plugin, the advancement provider contract or the provider registry

- `libs/plugins/**/*.spec.ts`
- `libs/characters/src/application/advancement/*.spec.ts` and
  `libs/characters/src/infrastructure/persistence/drizzle-character-derived-state.repository.spec.ts`
- `libs/game-systems/src/infrastructure/built-in-advancement-providers.spec.ts`,
  `game-system-registry.spec.ts` and `libs/game-systems/src/game-systems.module.spec.ts`
- `libs/game-systems/src/infrastructure/system-module.loader.capabilities.spec.ts`
- `libs/game-systems/src/bundled-systems/srd5e-basic/*.spec.ts` and
  `libs/play/src/application/module-examples/runner.srd5e-basic.spec.ts`
- For a provider's lookup or how it is built from a module's compendium:
  `libs/game-systems/src/infrastructure/system-sources/registry-character-rules-lookups.spec.ts`,
  and `libs/play/src/application/live-session/runtime-state.spec.ts` and
  `libs/play/src/application/tool-server/tool-providers.turn-events.spec.ts`, whose rules lookups
  (`createSpellGrantRulesLookups`) build on the `srd5e-basic` lookup
- For a provider's owned-collection rules (`ownedCollectionRules`) or how characters applies them:
  `libs/characters/src/domain/owned-collection.spec.ts`,
  `libs/characters/src/application/owned-collections/*.spec.ts`, the owned item and power
  commands' and tools' specs in `libs/characters/src/`, and
  `libs/game-systems/src/bundled-systems/srd5e-basic/owned-collection-rules.spec.ts`; a change to
  what `list_power_state` returns or a tool's description updates the `tools/list` snapshot
- For a provider's derived cache for encounter entities (`encounterEntityDerivedCache`) or how
  characters reads it: `libs/characters/src/application/encounter-entities/encounter-entity-derived-caches.spec.ts`,
  `libs/characters/src/application/runtime-subject-sheets.spec.ts`, `libs/checks/src/**/*.spec.ts`,
  `libs/game-systems/src/bundled-systems/srd5e-basic/creature-derived-caches.spec.ts` and
  `example-derived-caches.spec.ts` (a creature stand-in's `defense`), and
  `libs/play/src/application/live-session/encounter-entity-checks.spec.ts`, which resolves through
  the tools against an `srd5e-basic` creature. The cache is computed on each read and never
  stored, so a change to it needs no version bump
- For a change to the derived cache's shape or its numbers: bump the provider's version, so the
  session startup compiles stored characters again (one that fails keeps its stored derived and
  runtime state, unreconciled, and is logged as `derived_state_compile_failed`), and run
  `libs/play/src/application/live-session/session-startup.derived-state.spec.ts`; update the
  authored derived caches of the module's `examples/`, which
  `libs/game-systems/src/bundled-systems/srd5e-basic/example-derived-caches.spec.ts` compares with
  what the provider compiles

## Projects and import rules

Adding, moving or renaming a project, or changing the import rules.

- each project's `package.json` (`exports`, tags) and `tsconfig.json`, and `npx nx show projects`
- `npx nx sync` (CI runs `nx sync:check`)
- the `depConstraints` in `eslint.config.mjs` and the lists in `eslint/layers.mjs`
- `tools/architecture/src/*.spec.ts` (`module-boundaries.spec.ts`, `layers.spec.ts`,
  `no-type-import-injection.spec.ts`)
- `docs/architecture/design.md` sections 1.2, 1.4 and 1.6, and `context-map.md`

## The toolchain

`nx.json`, a project's `package.json`, tsconfig files or `vitest.config.mts`, an app's
`rolldown.config.ts`, `tools/build/`, or the Node versions (`engines`, `.nvmrc`, the CI workflow).

- `npm run dev` on a real terminal: the TUI renders and takes keys
- `apps/mcp-server-e2e/src/*.spec.ts`, which start the MCP server bundle (and
  `bundle-contents.spec.ts` reads it: no provider adapter or SDK in it); CI's `e2e-node-24` job
  runs them on Node 24.15.0, the floor, because Claude Desktop runs the server on Node 24. Every
  bundle targets that floor, which `tools/build/app-bundle.ts` reads from `engines`;
  `apps/mcp-server/src/node-runtime-check.spec.ts` fails when the server's own check
  (`MINIMUM_NODE`) names another, and `claude-desktop-extension.spec.ts` when the manifest does
- `npm run module:check`, which runs the module-check bundle
- `tools/build/*.spec.ts`, which the root project's `test` target runs (`npx nx test storywarden`):
  `third-party-notices.spec.ts` pins how a bundle's third-party notices find its packages and
  quote their licenses
- An update of rolldown: rolldown embeds Oxc's decorator helpers from `@oxc-project/runtime`, and
  the notices quote that package's license files as installed, so the root `package.json` pins it
  in `devDependencies` to the version rolldown embeds (`0.160.0` with rolldown 1.3.4). When a new
  rolldown embeds another version, every app's build fails and names the command that pins it,
  `npm install --save-dev --save-exact @oxc-project/runtime@<version>`; `nx.json` makes the
  package an input of every `build`, so the pin's change rebuilds the apps
- `docs/architecture/design.md` section 10, and the `nx` and `nestjs` skills

## The Claude Desktop extension

`apps/mcp-server/extension/` (the assembly script, the manifest it writes, the icon), the
`pack-extension` target, the `@anthropic-ai/mcpb` version, the MCP server's entry (`main.ts`), the
root `LICENSE` or a `license` field, the upload step in `.github/workflows/ci.yml`, the
third-party notices (`tools/build/third-party-notices.ts` and the standard license texts in
`tools/build/licenses/`), or a package the server bundles. A new package that declares no license,
or ships no license file and declares one without a standard text in `tools/build/licenses/`,
fails the build until that text is added.

- `npx nx run @storywarden/mcp-server:pack-extension`, whose `mcpb pack` validates the manifest and
  the icon
- `apps/mcp-server-e2e/src/claude-desktop-extension.spec.ts` (the manifest, the files, the
  licenses, the notices of every package in the server bundle's source maps, and the server
  started as Claude Desktop starts it), on Node 24.15.0 too for a change to what the server runs,
  and `node-runtime.spec.ts` for the entry
- `tools/build/third-party-notices.spec.ts` (`npx nx test storywarden`) for the notices
- For an update of `@anthropic-ai/mcpb`: the root `package.json`'s `overrides` lifts `tmp` under
  `external-editor` to `^0.2.7`, a fixed release (SW-153). mcpb 2.1.2 brings `external-editor`
  through `@inquirer/prompts` for `mcpb init`'s editor prompt, and `external-editor` 3.1.0 asks
  for `tmp` `^0.0.33`.
  Drop the entry when mcpb stops bringing `external-editor` or brings a fixed `tmp`.
  `pack-extension` tests the override, since `mcpb pack` loads `@inquirer/prompts` when it
  starts. When the hoisted copy already satisfies an override, `npm install` keeps a nested copy
  locked before it, which the override excludes; `npm install --prefer-dedupe` removed it in
  SW-153 without moving any other package, but compare the lockfile after it
- `docs/claude-desktop-extension.md` ("The Extension"), the player guide
  `docs/playing-in-claude-desktop.md` for anything a player sees (installing, the settings, the
  data folder), the manual proof in `docs/current-state.md`, and `docs/distribution-notes.md`

## Where an app finds its data directory and system modules

`resolveDataDir`, `resolveDatabaseFile`, `databaseFileIn` and `bundledSystemsRoot` in
`libs/core/src/config/`, play's `machine` option, or the MCP server's path arguments.

- `libs/core/src/config/*.spec.ts` (every platform's default, with injected values)
- `libs/play/src/play.module.spec.ts`, `apps/tui/src/tui.module.spec.ts` and
  `apps/mcp-server/src/parse-mcp-server-args.spec.ts`
- `apps/mcp-server-e2e/src/default-paths.spec.ts`, which starts the built server without path
  arguments under a temporary home folder
- `npm run module:check`, whose bundle finds `systems/` the same way
- `docs/configuration.md` ("The Data Directory", "The MCP Server"), the player guide's "Where
  Your Data Lives" (`docs/playing-in-claude-desktop.md`), `.env.example`, `CLAUDE.md` (which
  names the data directory) and design doc 4.1 ("Data directory") and section 10

## How the TUI reads its settings

`apps/tui/src/env-file.ts` (the optional `.env` of the folder the TUI starts in) or the
environment the TUI's entry passes on.

- `apps/tui/src/env-file.spec.ts` (no file, a file, the environment winning, an unreadable file)
- the built TUI (`npx nx run @storywarden/tui:build`) run with `node` from a folder with no
  `.env` and stdin not a terminal: it stops at the TTY check, not on the missing file
- `apps/tui/src/tui.module.spec.ts`: without `STORYWARDEN_PROVIDER` the context refuses to start,
  naming the variable, its values and their keys, and opens no database
- `docs/configuration.md` and design doc 4.1 ("Configuration" and "The AI provider")

## How an app's entry tells that it runs as the program

`runsAsProgram` in `libs/shared/src/process/`, or the check at the end of an app's `main.ts`
(`main.tsx` for the TUI).

- `libs/shared/src/process/runs-as-program.spec.ts` (the module's own path, a path through a link
  to it or through a linked folder, another file, no file)
- `apps/tui/src/main.bundle.spec.ts` and `apps/module-check/src/main.bundle.spec.ts`, which start
  the built app through a symbolic link (their `test` targets build it first)
- `apps/mcp-server-e2e/src/claude-desktop-extension.spec.ts` (the extension started from a folder
  reached through a link) and `node-runtime.spec.ts` (the entry's Node check)
- design doc section 10 ("Build and run")

## Any text or file name in the tree

Every change: a doc, a comment, a prompt, a spec fixture, a module's text, a file name, the
lockfile or a generated file, anything git tracks or would track outside `docs/history/`.

- `tools/architecture/src/forbidden-terms.spec.ts`
  (`npx nx test @storywarden/architecture -- src/forbidden-terms.spec.ts`): no text and no path
  names the project's earlier working name, the trademark the 5e module avoids or a link into the
  private issue tracker, and every match is listed as `path:line: text`. Write "Storywarden" and
  "5e", and name an issue by its id. Every file git does not ignore is an input of the project's
  `test` target, so `nx affected` runs it for any change. A new forbidden term goes into the
  spec's list with its reason.

## Docs that change with the code

When a change makes one of these wrong, fix it in the same change:

- `CLAUDE.md` (status, key paths, rules, commands) and this skill (the reference that covers the
  area, and this file's lists)
- `docs/architecture/design.md` for a design decision, `docs/architecture/overview.md` for the
  runtime flow, `docs/architecture/invariants.md` for an invariant
- `docs/current-state.md` for what the platform can do, and `README.md` when that changes its
  features, getting started, or status and direction
- `docs/playing-in-the-terminal.md` for what a player does or sees in the TUI: a slash command
  (`apps/tui/src/commands/catalog.spec.ts` checks its "Commands" list against the TUI's command
  catalog), the keys, the mouse
- `docs/configuration.md` for an environment variable, a default model, what drives a session's
  cost, the data directory and the MCP server's arguments
- `CONTRIBUTING.md` for the scripts, the verification set and the pull request rules
- `docs/playing-in-claude-desktop.md` for what a player does or sees in Claude Desktop: the host
  tools' flow, hidden results, the data directory
- `docs/architecture/ai-adapters.md` for the AI runtime port and its adapters

The records in `docs/history/` are the exception: they keep the paths and names of their time and
never change with the code. A change that moves a file they link to may fix the link, nothing else.
