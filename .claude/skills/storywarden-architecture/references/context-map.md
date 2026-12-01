# Context map

What each app and library owns, how its Nest module is wired, and who may import it. Read it
when you need to find where something lives, decide which library a change belongs to, or check
whether an import is allowed. The design behind it is section 2 of `docs/architecture/design.md`;
the tags and constraints are in its section 1.4 and in `eslint.config.mjs`.

## Contents

- Who may import whom
- Apps: `tui`, `mcp-server`, `module-check`, `mcp-server-e2e`
- `play`
- `campaigns`
- `characters`
- `combat`
- `checks`
- `narrative`
- `rules`
- `audit`
- `game-systems`
- `core` and `shared`
- Plugins
- Workspace tooling and `systems/`

## Who may import whom

Every project has one `scope:` and one `type:` tag in its `package.json` (`nx.tags`).
`@nx/enforce-module-boundaries` in `eslint.config.mjs` holds the constraints and reports cycles.
Specs count as code of their project: a spec may import only what its project may.

| Project (scope)                  | May import                                                          |
| -------------------------------- | ------------------------------------------------------------------- |
| `shared`                         | nothing                                                             |
| `core`                           | shared                                                              |
| `audit`                          | core, shared                                                        |
| `rules`                          | audit, core, shared                                                 |
| `characters`                     | rules, audit, core, shared                                          |
| `combat`, `checks`, `campaigns`  | characters, audit, core, shared                                     |
| `narrative`                      | campaigns, characters, audit, core, shared                          |
| `game-systems`                   | characters, combat, checks, narrative, rules, plugins, core, shared |
| `play`                           | every feature library, core, shared                                 |
| `plugins` (`srd5e-v1`)           | characters, rules, shared                                           |
| `tui`                            | play, shared                                                        |
| `mcp-server`, `mcp-server-e2e`   | every feature library, core, shared                                 |
| `module-check`                   | game-systems, core, shared                                          |
| `tooling` (`tools/architecture`) | nothing (it reads the ESLint configuration)                         |

The contexts form one acyclic chain:
`audit ← rules ← characters ← {combat, checks, campaigns} ← narrative ← game-systems ← play`.
A new edge is one tag in one constraint, and only if the graph stays acyclic. When a library
needs something from a library later in the chain (characters needs combat to remove
combatants, every context needs game-systems for its pinned module), it owns a port and play
binds it (`modules-and-ports.md`, "Ports implemented by a later library").

Entry points: each context library has `@storywarden/<lib>` and `@storywarden/<lib>/testing`;
play also has `@storywarden/play/ai-providers`, which re-exports core's `AiModule` for the TUI.
Core has `@storywarden/core/ai`, `/ai-providers`, `/config`, `/database`, `/filesystem`, `/mcp`
and `/testing`;
shared has `@storywarden/shared/domain`, `/process`, `/util` and `/testing`; the plugin has
`@storywarden/plugin-srd5e-v1`. Apps have no entry points.

## Apps

**`apps/tui/`** (`scope:tui`, `npm run dev`): the ink terminal app, a thin client of play.
`src/main.tsx` resolves `AppPaths` (the `systems/` folder, with `bundledSystemsRoot`, and the built
MCP server) from its own location, three folders below the workspace root in `src/` and in its
bundle alike, loads the optional `.env` of the folder it starts in into `process.env`
(`src/env-file.ts`), reads the user's machine (`process.platform`, `os.homedir()`), and creates the
application context of `TuiModule` (`src/tui.module.ts`, which imports `PlayModule.forRoot` with
`process.env`, the machine, those paths and `AiModule` from `@storywarden/play/ai-providers`, the
configured provider's adapter; no use case computes a path from its own file). It takes
the facade from the context (`StorywardenService.open()`), renders the app, and closes the context
when the TUI exits, on the forced exit (a second Ctrl+C while the GM thinks) and on SIGTERM, SIGHUP
or SIGINT. Folders: `commands/` (parser and command catalog), `controller/`
(`createTuiController(storywarden)`: state machine, routing, dialog), `presenters/` (all
player-facing text), components and hooks. React files keep React names, not Nest suffixes.

**`apps/mcp-server/`** (`scope:mcp-server`): the stdio MCP server an MCP client starts with no
required argument, and keeps for as long as the client runs; the client's model is the GM.
`src/main.ts` checks that the Node is 24.15 or newer with `node:sqlite` (`node-runtime-check.ts`)
and only then imports `src/launch.ts`, which parses the arguments (`parseMcpServerArgs` in
`parse-mcp-server-args.ts`, next to its only user; the type `McpServerPaths` in
`mcp-server-args.ts`): `--data-file` and `--systems-root`, both optional, override what core's
resolver finds (the database in the user's data directory, the modules of the install). It starts
the server, closes the database in a synchronous `exit` listener (Claude Desktop ends the process
at once on SIGTERM), and closes its context when the client closes stdin and on SIGTERM, SIGHUP and
SIGINT. `server.ts` creates the context of `McpServerModule.forRoot(paths)` (`mcp-server.module.ts`,
which imports `PlayModule` on those paths with an empty environment and
`AgentRuntimeModule.forRuntime(new UnconfiguredAgentRuntime(MCP_SERVER_RUNS_NO_GM))`, so its
bundle carries no provider adapter or SDK; `apps/mcp-server-e2e/src/bundle-contents.spec.ts` pins
that) with `StderrLogger`, because
stdout carries the protocol. Its one provider, `StdioServer`, the thin wrapper over the MCP SDK,
takes the tools of one connection from play's `HostToolRegistries.connect()`, holds them, and
registers them in order. Its `src/testing/` has `connectHostTools` (a connection's tools without
stdio) and `openSessionTools` (the same after `choose_campaign` and `open_session`). Its
`extension/` is the Claude Desktop extension: `assemble-extension.ts`, which the `pack-extension`
target runs before `mcpb pack` (the manifest, the icon, the root `LICENSE`, the bundle,
`systems/` without `examples/`, and `THIRD_PARTY_NOTICES.md`), and `icon.png`; the packed
`extension/dist/storywarden.mcpb` is git-ignored.

**`apps/module-check/`** (`scope:module-check`, `npm run module:check`): `src/main.ts` parses
one optional argument, `<system-id>[@<version>]`, creates the context of `ModuleCheckModule`
(`GameSystemsModule.forRoot` on the systems root it resolves from its own location with
`bundledSystemsRoot`, plus `CqrsModule.forRoot()` because it runs without play), dispatches
`CheckModulesQuery`, prints the report and closes the context. No database, no environment.

**`apps/mcp-server-e2e/`** (`type:e2e`, target `e2e`): specs that drive the built server bundle:
`golden-session.spec.ts`, `mcp-stdio.spec.ts` with the `tools/list` snapshot in
`src/__snapshots__/tools-list.json`, `shutdown.spec.ts` (the process closes its database when it
stops), `default-paths.spec.ts` (the database and the modules it finds without path arguments),
`legacy-database.spec.ts` (a turn on a database the pre-Drizzle runner migrated) and
`bundle-contents.spec.ts` (no module of core's `/ai-providers` and no AI provider SDK in the
bundle, read from its source maps and chunks) and `claude-desktop-extension.spec.ts` (the packed
extension, started as Claude Desktop starts it).

## `play`

`libs/play/` (`scope:play`): the use cases, typed operations that know no player text and no
slash syntax, and the root module of the runtime.

- `application/api/`: the contract types the apps use (handles, views, results, `AppPaths`).
- `application/storywarden/`: the facade. `StorywardenService.open()` hands out `Storywarden`
  with its `CampaignOnboarding` and `SessionHandle` handles; every operation dispatches a
  command or query of play or another context.
- `application/commands/` and `queries/`: play's own flows across the contexts.
  `OpenLiveSessionCommand` (`gm: 'external'` opens a session without an internal GM), which
  dispatches `CloseAbandonedProgressCommand` (the turns and the begun step an earlier process
  left in progress, closed at a session's first open in the context); the GM's
  operations (design doc 7.6) `BeginGmTurnCommand`, `CompleteGmTurnCommand`,
  `FailGmTurnCommand`, `OpenImplicitTurnCommand` (an implicit turn for a GM's call of a tool
  that writes outside a turn), `BeginSessionOpeningCommand`, `RecordSessionOpeningCommand`,
  `FailSessionOpeningCommand`, `BeginSessionWrapUpCommand`, `RecordSessionWrapUpCommand`,
  `FailSessionWrapUpCommand`; the internal GM's compositions `PlayTurnCommand`,
  `NarrateOpeningCommand`, `WrapUpSessionCommand`; `EndSessionWithoutWrapUpCommand`, which ends
  a campaign's open session that no live session plays, such as one that keeps failing to open,
  with no wrap-up and an owner entry that campaigns' end logs with the close;
  `DraftCampaignCommand`; `ExplainTurnQuery`,
  `GetRuntimeResourcesQuery`, `GetTurnContextQuery` and `GetLifecycleContextQuery`, the GM's
  context, `GetGmSessionBriefQuery`, the standing instructions and the story an external GM takes
  a session up with, and `GetOpeningKindQuery`, whether a session opens as new or resumes;
  `OpenExternalGmSessionCommand`, which opens a campaign's open or next session for an external
  GM, such as an MCP client's model, once the campaign has a playable character;
  `SetUpCampaignCommand` (create a campaign on an installed module, under a name that is not
  blank) and `GetCampaignToPlayQuery` (a campaign, once its pinned module loads), which the facade
  and the MCP host tools both run. For an operation
  another context already has a command or query for, the facade dispatches that one.
  The campaign studio's `GetCampaignDraftBriefQuery` and `SubmitCampaignDraftCommand` are the
  brief and the submission that any model writes a draft through; `DraftCampaignCommand` composes
  them with the draft agent.
- `domain/`: the rules of what a live session has in progress (`session-progress.ts`): its turn
  (`active-turn.ts`: a begun or an implicit turn) and the begun step of its opening or wrap-up
  (`lifecycle-step.ts`), with `GmTurnError`, `LifecycleStepError` and `SessionEndedError`; and
  `abandoned-step.ts`, the log entries of each step and when the log leaves one begun.
- `application/characters/`: `CharacterHandles`, which hands out `CampaignCharacters`.
- `application/live-session/`: `LiveSessions` (dispatches `OpenLiveSessionCommand`, then builds
  the handle with `SessionHandles`), `LiveSessionRuntimes` (the in-memory part of each live
  session, its internal GM if it has one, its turn in progress, its begun step and the queue of
  its turn changes, keyed by the exact session value its commands carry, and which sessions have
  closed what earlier processes left in progress), `TurnChanges` (runs
  each change of what a session has in progress as one queued turn change), `SessionStartup`
  (indexes the pinned rules pack, then repairs and reconciles the session's characters). `gm/` is
  the GM agent: contract and instructions, the GM brief (`gm-brief.ts`, one builder for every GM),
  its rendering into the internal GM's input, the context packet, the GM session on the
  `AgentRuntime` port.
- `application/studio/`: the campaign studio. The draft's zod schema and its check and slug
  (`campaign-draft.ts`), the brief (`campaign-draft-brief.ts`), the theme rule
  (`campaign-draft-theme.ts`), `NoCampaignDraftError`, and the draft agent on the `AgentRuntime`
  port (`draft-agent.ts`).
- `application/tool-server/`: `TOOL_PROVIDERS` (every tool class in registration order),
  `ToolRegistries` (the registry per `turnContextAvailable`), `GmToolRegistries` (the tools of a
  live session's GM, the internal GM's in process and an external GM's over MCP: each call is one
  turn change, in the turn in progress or, for a tool that writes, an implicit turn opened for
  it).
- `presenters/mcp/`: the MCP host tools for an MCP client (design doc 6.5).
  `HOST_TOOL_PROVIDERS` (`HostCampaignTools`, `HostCharacterTools`, `HostSessionTools`,
  `HostOpeningTools`, `HostTurnTools`, `HostWrapUpTools`, `HostCampaignDraftTools`,
  `HostOwnerTools`, in registration order), whose `@HostTool` methods (`host-tool.decorator.ts`,
  the tool kind `HOST_TOOLS`) take a `HostConnection` (what one client connection plays: a
  campaign with its character handle, its open session with that session's external GM tools,
  and every campaign it played before, so a session it comes back to resumes) instead of a
  session; `HostToolRegistries.connect()`, which makes a connection and returns its tools, the
  host tools then every session tool, a session tool failing with an error that names
  `open_session` while none is open; `GM_PROTOCOL` and `HOST_SERVER_INSTRUCTIONS`
  (`gm-protocol.ts`), how the client's model drives a session, which `open_session` returns and
  the server's `instructions` copy; `dto/host.dto.ts`, `dto/gm.dto.ts` and `dto/owner.dto.ts`.
  They are not in `TOOL_PROVIDERS`, so the GM's wrapper never runs one.
- `application/ports/`: `PromptBundles`, with its file-system adapter in `infrastructure/`.
- `application/play-contexts.ts`: builds `CampaignContext` and `SessionContext` values; the
  session's `turn` is a getter read at each access.
- `application/module-examples/`: runs module examples. Only specs import it, so authoring
  examples never reach the runtime.
- `play.module.ts`: `PlayModule.forRoot(options)`, whose options are `env`, `systemsRoot`, `ai`
  (the module that provides the `AgentRuntime`, which the app chooses: `AiModule` in the TUI,
  `AgentRuntimeModule.forRuntime(...)` in the MCP server and the specs), and the optional
  `dataFile`, `machine` (the user's platform and home folder, for the default data directory) and
  `characterRulesLookups`, a replacement only specs pass. It imports `ConfigModule`, the `ai`
  module, `DatabaseModule` (after the agent runtime, see `modules-and-ports.md`),
  `CqrsModule.forRoot()`, every context module, `GameSystemsModule.forRoot({ systemsRoot })` and
  `ContextPortsModule.forRoot(gameSystems, characterRulesLookups)`; it provides play's own
  providers and handlers, and exports `HostToolRegistries` for the MCP server's root module.
- `ai-providers/index.ts`: the `/ai-providers` entry point, which re-exports core's `AiModule` for
  the TUI. It is apart from the main entry point, which the MCP server imports, so the server
  bundles no provider SDK.
- `context-ports.module.ts`: `ContextPortsModule`, the bindings of ports a later library
  implements (`modules-and-ports.md`).

## `campaigns`

`libs/campaigns/` (`scope:campaigns`): campaigns, canon, checkpoints, campaign files, campaign
policy (`domain/policy/`, `infrastructure/campaign-policy.loader.ts`, policy versions),
sessions, scene and recap, campaign drafts; the scene tools.

- Aggregates: `Campaign` (its pin, which never changes, and its `PolicyVersion` entities, one
  active) and `Session` (its lifecycle, which ends once, and its `Scene` value object).
- Commands: create and ensure a campaign, draft and activate a policy version, start, ensure
  and end a session (the end answers whether it closed the session, and logs the entry its caller
  hands it in the same transaction), update the scene and the recap, save a checkpoint, write a
  campaign draft into canon. Queries: a campaign, the campaign listing, the active policy, a policy diff, a
  session, a campaign's open session, the scene, a checkpoint. A checkpoint is saved with its campaign and session;
  `GetCheckpointQuery(campaign, id)` finds only the campaign's.
- `CampaignsModule` imports `AuditModule` and `CharactersModule` (a checkpoint holds the party).
  It binds and exports the five repository ports (`CampaignRepository`, `CanonRepository`,
  `SessionRepository`, `PolicyVersionRepository`, `CheckpointRepository`) and
  `CampaignPolicyFiles` (the policy files in each campaign's folder, with a new campaign's
  default policy), and provides the handlers and `SceneTools`.

## `characters`

`libs/characters/` (`scope:characters`): runtime subjects. Characters (schema, creation,
import and export, reconciliation), resources, effects and recovery, advancement (derived state
and the provider registry mechanics), owned items and prepared powers, encounter entities; their
tools.

- Aggregates: `Character` (`domain/character.ts`: its module sheet, whose version counts each
  sheet it was given, and its derived cache); `RuntimeSubjectState` (a subject's resources and
  effects, with value objects such as `ResourcePool`, `EffectDuration` and `ReasonCode`; it
  records each change as an event, reconciles a character's resources with its module and
  sheet in `domain/state-reconciliation.ts`, and starts a new encounter entity's by the same
  reconciliation); `OwnedCollection` (items and prepared powers,
  with the `OwnedItem` entity and the `ItemLocation` and `PackRef` value objects);
  `EncounterEntity`. `CharacterCreation` (`domain/character-creation.ts`) holds the creation
  rules.
- Commands and queries: import a template, start a creation draft, answer a creation step,
  create the character of a completed draft, export and reload its YAML sheet, the startup
  repair and reconciliation, `ListCharactersQuery`, `ListCharacterTemplatesQuery` (the bundled
  and library templates a campaign can import, and apart the files that do not read; an unknown
  id is `CharacterTemplateNotFoundError`, and a draft names its step's options); spend, restore and set a resource, apply,
  remove and expire effects, apply a recovery, the runtime state and expiry queries; grant and
  move an item, prepare and unprepare a power, `ListOwnedItemsQuery`, `GetPowerStateQuery`;
  instantiate an encounter entity of the session (into an encounter no combat started yet, or an
  active one of the session; it starts the entity's resources against `RuntimeSubjectSheets.ofEntity`
  and logs them as `encounter_entity_resources_initialized`), and remove one of the session's (the removal also removes its combatants through the `CombatantRemoval` port and
  discards its runtime state).
- Collaborators of the handlers, in `application/`: `characters/` (`NewCharacters`,
  `CampaignSheets`, `CharacterProjections`, `CharacterScope`), `owned-collections/`
  (`OwnedCollections`, which runs a collection change inside the caller's transaction, and
  `CharacterCollectionRules`, the pinned module's `OwnedCollectionRules` for a character's sheet,
  which its advancement provider sets), `state/` (`CharacterEffectExpiry`, `RecoveryStateService` and the other services combat calls
  inside its own transaction), `advancement/`, `encounter-entities/` (`EncounterEntityScope`,
  an entity belongs to the session that instantiated it, `CompendiumBlueprints`, and
  `EncounterEntityDerivedCaches`, the derived cache the module's provider computes from an
  entity's module state, on each read, which `RuntimeSubjectSheets` gives the checks),
  `runtime-subject-scope.ts` (`RuntimeSubjectScope`, the scope check of a character or entity
  subject, which combat also uses; `requireActive` also refuses a removed entity, for a write that
  brings a subject into play or changes its resources and effects, and `listActive` lists the campaign's characters and the session's
  active entities, whose effects count down as time passes) and `commands/collection-changes.ts`.
  Design doc 5.8 lists every scope check.
- `CharactersModule` imports `AuditModule` and `RulesModule` (encounter blueprints come from the
  compendium). It binds nine repository ports and the file ports `CharacterSchemas`,
  `CharacterCreationConfigs` and `CharacterSheetFiles`, provides the services, handlers and
  seven tool classes, and injects five ports other libraries implement:
  `CharactersSystemSource`, `AdvancementProviders` and `CharacterRulesLookups` (game-systems)
  and `CombatantRemoval` and `SessionEncounters` (combat). The advancement provider contract the plugins implement is
  in `application/ports/`.

## `combat`

`libs/combat/` (`scope:combat`): combat, initiative, time, travel, rest and progression state;
the combat tools. The one event-sourced context (design doc 7.4).

- Aggregate: `CombatSession` (`domain/combat-session.ts`, with the `Encounter` and `Combatant`
  entities and one event class per progression record kind in `domain/events/`).
  `CombatSessionRepository` replays it from the session's progression records, the event store,
  and saves new events as records while it updates the projected combat state, the read model,
  in the same transaction.
- The fourteen mutating tools dispatch one command each. Every handler runs its change through
  `CombatChanges` (`application/commands/combat-changes.ts`: load, the aggregate's method,
  save, effect expiry and recovery through `ProgressionSideEffects`, the `progression_committed`
  audit entry, the snapshot) in one synchronous transaction. `get_cadence_state` and play ask
  `GetCombatStateQuery`; `combatCommandFor` turns a module example's command into a command.
- `CombatModule` imports `AuditModule` and `CharactersModule`, binds `CombatStateRepository`,
  `ProgressionRepository` and `CombatSessionRepository`, provides the handlers, `CombatantRemover`
  (which serves characters' `CombatantRemoval` and records the removal as one `combatants_detached`
  progression record per encounter) and `CombatSessionEncounters` (which serves characters'
  `SessionEncounters`) and `CombatTools`, exports those three, and injects `CombatSystemSource`.
  `start_combat`, `add_combatant` and `start_rest` check their subjects through characters'
  `RuntimeSubjectScope`; `start_combat` and `add_combatant` ask `requireActive`, so a removed
  encounter entity cannot join combat again. `ProgressionSideEffects` counts down the effects of
  the subjects its `listActive` names as time passes, and of an encounter's combatants as its
  rounds advance.

## `checks`

`libs/checks/` (`scope:checks`): generic mechanical resolution and dice; the dice and check
tools. No aggregate: a check is a pure rule over value objects.

- The check tools dispatch `ResolveCheckCommand`, `ResolveSaveCommand`, `ResolveAttackCommand`
  and `ResolveContestCommand` (also exported for play's example harness). Each handler asks
  `GetCheckProfileQuery` for the profile, checks the request's `profileArguments` against the
  profile's parameters (`ProfileArguments`), reads the subjects through `CheckSubjects`, runs the
  domain rules (`domain/check-resolution.ts` over `domain/value-objects/`), appends
  `resolution_resolved` with the session's turn and publishes `CheckResolvedEvent` or a sibling.
  `domain/profile-parameters.ts` holds the parameter format and the load-time check that each
  `{name}` placeholder names a declared parameter.
- `roll_dice` dispatches `RollDiceCommand`, whose handler rolls and appends `dice_rolled`
  (`owner_audit`) with the session's turn. No tool input takes a seed: every roll draws its seed
  from the port `DiceSeeds` (exported, so specs can override it), and the domain rolls from it.
- `ChecksModule` imports `AuditModule` and `CharactersModule`, binds `DiceSeeds` to
  `CryptoDiceSeeds` (`randomInt` from `node:crypto`), provides `CheckSubjects`, the handlers,
  `DiceTools` and `ChecksTools`, exports the two tool classes, and injects `ChecksSystemSource`.

## `narrative`

`libs/narrative/` (`scope:narrative`): narrative refs, relationships, consequences, threads,
the packet projection for the GM, and narrative influences; the narrative tools.

- Aggregates: `RegisteredNarrativeRef`, and `RelationshipState`, `NarrativeConsequence` and
  `NarrativeThread` on the base `NarrativeState`, which guards the lifecycle (a terminal status
  never changes again, though promotion still can; a retired ref is not registered again). A
  campaign has at most one active relationship per kind and endpoints; after one ends, the same
  kind and endpoints start a new relationship.
- Seven commands for the tools; `ListNarrativeStateQuery` and `GetNarrativeContextQuery` (the
  GM's context packet). Play's turn finalizes and discards its pending influences and the live
  session drains those a crash left, with `FinalizeNarrativeInfluencesCommand`,
  `DiscardNarrativeInfluencesCommand` and `DrainNarrativeInfluencesCommand`.
- A pinned module's narrative kinds are `NarrativeKindCatalog` (`domain/`), compiled once per
  pin by `NarrativeKindCatalogs` from the `NarrativeSystemSource` port.
- `NarrativeModule` imports `AuditModule`, `CampaignsModule` and `CharactersModule` (refs
  resolve against the campaign and its characters), binds and exports five repository ports,
  and provides the ref resolver, the kind catalogs, the state store, `NarrativeInfluenceService`,
  the handlers and the two tool classes.

## `rules`

`libs/rules/` (`scope:rules`): rules packs, the compendium and rules search; the rules tools.

- Every lookup reads one pack, whose id `RulesRepository` requires; handlers take it from the
  campaign's pin, which keeps lookups scoped to the pinned module.
- `IndexRulesPackCommand` (session startup) indexes the pinned pack; `LookUpRulesCommand`
  (`lookup_rules` and `/rules`) searches it and appends `rules_lookup` with the session's turn;
  the compendium tools dispatch `GetCompendiumEntryQuery`, `GetCompendiumRecordsQuery`,
  `GetRelatedRecordsQuery` and `GetPlayBundleQuery`; the GM context uses `SearchRulesQuery`,
  which logs nothing.
- `RulesModule` imports `AuditModule`, binds `RulesRepository` to `DrizzleRulesRepository`,
  provides the handlers and `RulesTools`, exports both, and injects `RulesSystemSource`.

## `audit`

`libs/audit/` (`scope:audit`): the event log, turns, turn explanations and the owner audit.

- `StartTurnCommand`, `RecordGmResponseCommand`, `CompleteTurnCommand` and `FailTurnCommand`
  (play's GM turn); `AbandonTurnsInProgressCommand` (play's open of a session: each turn a stopped
  process left in progress fails and logs `turn_abandoned` in itself); `GetOwnerAuditQuery` and `GetTurnExplanationQuery` (`/audit`,
  `/explain-turn`), which list one owner audit (`ownerAuditOf`), of the session and of one turn:
  the structured explanations, and the rolls (`RESOLUTION_RESOLVED`, `DICE_ROLLED`, which checks
  appends) and hidden events no explanation covers.
- `AuditModule` binds `EventLogRepository`, `TurnRepository` and `ExplanationRepository`,
  provides the handlers, and exports the event log and explanation ports. Every other context
  appends to the event log inside its own transaction, so an audit entry commits or rolls back
  with the change it records; `append` takes the visibility and the turn as required options.
- The event log refuses an event into a turn that is not `in_progress`, or whose session is not
  `open`, with `TurnEndedError` (the rule is `assertTurnTakesWrites` in `domain/turn-writes.ts`),
  checked in one transaction with the insert, so the change it records rolls back with it.
  `checkTurn` runs the same check for a write that stores a turn without an event (narrative's
  pending influence). Only the abandon's `turn_abandoned` and the drain's
  `narrative_influence_recorded` pass `settlesFailedTurn`, which lets them into a failed turn and
  an ended session, never a completed turn (design doc 7.6).

## `game-systems`

`libs/game-systems/` (`scope:game-systems`): system module discovery, loading, containment,
validation, the capability contract, and module authoring.

- `GameSystemsModule.forRoot({ systemsRoot })` provides and exports `GameSystemsOptions`,
  `BuiltInAdvancementProviders` and `GameSystemRegistry`
  (`infrastructure/game-system-registry.ts`, also bound as the `SystemModuleCatalog` port:
  `get(pin)` loads and validates a pinned module once per process; `installed()` and `list()`
  cover every installed module), and `ModuleInspector`. It imports no context module, so
  module-check boots without play.
- Queries: `ListInstalledSystemsQuery`, `GetSystemModuleQuery` (refuses a pin no installed
  folder matches) and `CheckModulesQuery`. `domain/` holds the diagnostics and the `ModuleRef`
  value object (`<id>@<version>`).
- The loader functions are test support (`@storywarden/game-systems/testing`); the runtime loads
  modules only through the registry.
- `application/authoring/`: the `module:check` checker (inspects a module, then validates its
  examples) and example loading and validation.
- `infrastructure/built-in-advancement-providers.ts`: the built-in provider registry assembled
  from `libs/plugins/`, which serves characters' `AdvancementProviders` port.
- `infrastructure/system-sources/`: `Registry<Context>SystemSource` adapters for the system
  ports of characters, combat, checks, narrative and rules, and `RegistryCharacterRulesLookups`,
  which serves the lookup a pinned module's provider builds from that module's compendium
  (characters' `createAdvancementLookup`).
- `bundled-systems/`: specs only. They test other libraries' classes on real system modules,
  which only game-systems can load.

## `core` and `shared`

`libs/core/` (`scope:core`), one library with several entry points:

- `/database`: `DatabaseModule` (global; opens and migrates the one connection of an application
  context with WAL and a busy timeout, provides it as `GameDatabase`, the Drizzle client as
  `DrizzleDatabase`, and `TransactionRunner`, and closes it with the context), the Drizzle schema
  of every table (`src/database/schema/`), the query helpers, row parsing, and the migrations
  (`persistence.md`).
- `/config`: the env config and the global `ConfigModule`, which provides `AppConfig`, and where
  an app finds its files: `resolveDataDir(env, machine?)` (`STORYWARDEN_DATA_DIR`, or the per-user
  `Storywarden` folder of the `UserMachine`), `databaseFileIn(dataDir)`,
  `resolveDatabaseFile(env, machine?)` and `bundledSystemsRoot(bundleUrl)` (the `systems/` folder
  installed with an app's bundle).
- `/ai`, which imports no provider SDK: the provider-neutral `AgentRuntime` port,
  `StructuredOutputError` and `parseStructuredOutput` (`structured-output.ts`, how every adapter
  reads a structured reply), the `AiConfig` union (`STORYWARDEN_PROVIDER`, whose name is
  `PROVIDER_ENV`, has no default) with each provider's config reader (`openai-config.ts`,
  `claude-config.ts`), the helpers every adapter may use (`json-schema.ts`, `agent-tool-call.ts`),
  `AgentRuntimeModule.forRuntime(runtime)` (provides a runtime the app holds) and
  `UnconfiguredAgentRuntime` (rejects every run and generation with the reason it is given, by
  default the one that names `STORYWARDEN_PROVIDER`).
- `/ai-providers`, which imports the SDKs: the OpenAI API adapter in `adapters/openai/`
  (`openai_api`), the Claude API adapter in `adapters/claude/` (`anthropic_api`), the adapter
  choice (`create-agent-runtime.ts`) and `AiModule`, which provides the configured provider's
  adapter and fails the bootstrap when the environment names none. Only the TUI imports it,
  through play's `/ai-providers`. It imports `/ai`'s folder (the port, the helpers, each
  adapter's config), never the other way round. `docs/architecture/ai-adapters.md` explains how
  to add a provider.
- `/mcp`: the `@Tool` decorator, the tool registry, the tool contract and `common.dto.ts`, the
  tool schemas every area shares.
- `/filesystem`: contained paths, for every path built from an id or locale.
- `/testing`: the scripted agent runtime and database helpers for specs (`testing.md`).

`libs/shared/` (`scope:shared`): `/domain` is the shared kernel: visibility, runtime subject
refs, pack-scoped refs, locales, the play context values and the domain bases `AggregateRoot`,
`VersionedAggregateRoot`, `Entity` and `ValueObject`. `/util` holds errors, JSON schema and JSON
pointer helpers, the safe path segment pattern (`SAFE_PATH_SEGMENT_PATTERN`) and `promiseTry`.
`/process` holds `runsAsProgram`, which every app's entry calls
to tell that Node runs it as the program, through a symbolic link too; it reads the filesystem, so
a domain may not import it. `/testing` holds `defined`, the typed `expect`, `notStubbed` and
`runThroughLink`. Its folders are its entry points, not layers.

## Plugins

`libs/plugins/srd5e-v1/` (`@storywarden/plugin-srd5e-v1`, `scope:plugins`, a flat
`src/`): the advancement-derived-state provider of the 5e SRD modules, code a system module
cannot express as data. Only game-systems imports a plugin and registers it in
`built-in-advancement-providers.ts`; every other library receives the registry through the
`AdvancementProviders` port. A system module cannot ship code that the runtime loads.

The provider keeps no copy of a module's data: `createSrd5eV1Lookup(compendium)` (`lookup.ts`,
over `compendium-reader.ts` and the record schemas in `compendium-records.ts`) reads the
compendium of the module that names it, which `RegistryCharacterRulesLookups` hands it per pin.
The lookup's readers (`characterClass`, `subclass`, `species`, `background`, `feature`, `item`,
`spell`, `skills`) throw `UnknownCompendiumRecordError` for a record the compendium lacks
(`findItem` answers `undefined` instead) and `InvalidCompendiumRecordError` for data the provider
cannot read; the SRD rules over those numbers are in `derived-values.ts` and
`proficiency-totals.ts`. The provider's `ownedCollectionRules` (`owned-collection-rules.ts`, over
`equipment-rules.ts` and `spell-preparation.ts`) sets the rules for a character's owned items and
prepared spells, and its `encounterEntityDerivedCache` (`creature-derived-cache.ts`) computes the
derived cache of an encounter entity of a creature from its record's data.

## Workspace tooling and `systems/`

- `tools/architecture/` (`scope:tooling`): specs that pin the workspace rules through the
  configuration ESLint resolves: the tags and constraints, the layer rule, the local rule; and
  `forbidden-terms.spec.ts`, which keeps forbidden terms out of every file and path outside
  `docs/history/`.
- `tools/build/`: `app-bundle.ts`, the rolldown config of every app (one ESM bundle in `dist/`,
  each migration's SQL copied to `dist/migrations/<migration>/`, and `THIRD_PARTY_NOTICES.md` when
  the bundle includes npm packages' code: the MCP server's packages, and in every app rolldown's
  runtime and the Oxc helpers it embeds from `@oxc-project/runtime`), `third-party-notices.ts`,
  the rolldown plugin that writes those notices, with the standard license texts it falls back on
  in `licenses/`, and `vitest-project.ts`, the Vitest config of every project. Its own specs run
  in the root project's `test` target (`tools/build/vitest.config.mts`). The e2e specs launch
  `node apps/mcp-server/dist/main.js`; the TUI's build does not build the MCP server.
- `eslint.config.mjs` and `eslint/`: the flat config with the dependency constraints,
  `layers.mjs` (generates the layer rule) and `no-type-import-injection.mjs`.
- `nx.json`, `tsconfig.base.json` and each project's `package.json`, `tsconfig*.json` and
  `vitest.config.mts`: the `nx` skill and design doc section 10. The root `package.json` is the
  Nx project `storywarden` (`scope:tooling`), which lints and type-checks the workspace tooling
  and runs the specs of `tools/build/`.
- `systems/<system-id>/<version>/`: the versioned system modules (`srd5e-basic`,
  `example-fantasy`, `reference-adventure`), data only; `systems/README.md` describes the format.
