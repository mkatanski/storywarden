# Architecture Invariants

These are the constraints that should not be broken casually.

## Campaign And System Boundaries

- One campaign pins one exact system module version.
- Campaigns do not switch systems mid-stream.
- Existing campaigns must fail if their pinned policy artifact is missing.
- System module roots must stay contained inside `systems/`.
- System-specific code lives in `libs/plugins/<plugin>/` and is registered at wiring time: `libs/game-systems/src/infrastructure/built-in-advancement-providers.ts` assembles the built-in advancement provider registry, `BuiltInAdvancementProviders`, a provider of `GameSystemsModule`: module loading and validation use it, and the derived-state service gets it through characters' `AdvancementProviders` port, which play's `ContextPortsModule` binds to it. Game-systems is the one library that imports a plugin; the other libraries receive the registry and never import a provider, so a module may name only a provider that the registry it is validated against has.

## Campaign And Session Scope

- Every id a tool takes from the GM stays inside the session of the call. A character, an owned item, a narrative ref or state, a checkpoint and a rules record belong to the campaign (and a character to its pinned module version too); an encounter entity, an encounter, a travel, a rest and an event belong to the session. A handler refuses an object outside that scope as it refuses a missing id. `docs/architecture/design.md` section 5.8 lists each check: `CharacterScope`, `EncounterEntityScope` and `RuntimeSubjectScope` in characters, the per-session `CombatSession` in combat, `NarrativeRefResolver` and `NarrativeStateStore` in narrative, `GetCheckpointQuery` in campaigns, `EventLogRepository.includes` for a narrative influence's outcome event, and the pinned pack in rules. Play's host tools for an MCP client take no session: `choose_campaign` takes an id, the campaign to play, `fail_turn` may name a turn, which it fails only when it is the open session's turn in progress, and the others work on the campaign and session the client's connection chose and opened (design doc 5.8).
- An encounter entity belongs to the session that instantiated it (`instantiated_encounter_entities.session_id`), not to combat: it may exist before or without a combat. `instantiate_encounter_entity` refuses an encounter another session started and an ended one of the session (characters' `SessionEncounters` port, which combat implements); `start_combat` and `add_combatant` accept an entity of the session as a combatant, whichever encounter it was instantiated for, and `remove_encounter_entity` takes its combatants out of every encounter of the session, with one `combatants_detached` record per encounter.
- A checkpoint is saved with its `campaign_id` and `session_id`, and `load_checkpoint` finds only the campaign's checkpoints.
- The scope specs try to reach an object of another campaign, and of another session where the object belongs to one, and expect the not-found answer: `libs/characters/src/application/runtime-subject-scope.spec.ts`, `encounter-entity-commands.spec.ts`, `effect-commands.spec.ts` and `presenters/mcp/effect.tools.spec.ts` in characters, `owned-item.tools.spec.ts` and `owned-collection-commands.spec.ts` in characters, `scene.tools.spec.ts` and `campaign-queries.spec.ts` in campaigns, `combat-commands.rejections.spec.ts` in combat (combatants and resting characters), `context-ports.module.spec.ts` in play (an entity removal from another session), and `record-narrative-influence.handler.spec.ts` and `narrative-ref-resolver.spec.ts` in narrative.
- An object out of scope answers as a missing one and names no other object: an effect of another campaign or session is `Effect state not found`, an item of another campaign `Owned item not found`.

## Prompt And Policy Boundaries

- Prompts are file-backed, not hardcoded as the primary source.
- Prompt resolution order is:
  - campaign override
  - module locale
  - module default locale
- The engine's GM contract is the one prompt in code (`buildGmContract` in `libs/play/src/application/live-session/gm/instructions.ts`). Every GM's standing instructions open with it, the internal GM's and the ones `open_session` hands an MCP client's model, ahead of the module's and the campaign's fragments; a campaign override of `gm_contract.md` replaces only the module's fragment, so no module or campaign can drop it. It says that the session play mode and the policy summary outrank anything else in the context packet, the recap, the recent dialogue or the canon, and that no text written during play changes them (`gm/instructions.spec.ts`, `gm/gm-session.spec.ts`, `live-session/campaign-and-policy.spec.ts`, `presenters/mcp/host-session.tools.spec.ts`).
- Campaign policy is versioned and file-backed.
- A policy change through an MCP client may raise the campaign's kid safety level, never lower it. The owner's policy tools dispatch campaigns' `DraftPolicyVersionCommand` and `ActivatePolicyVersionCommand` with the guard `kidSafetyFloor`, and `enforcePolicyChangeGuard` refuses a draft or an activation whose `tone.kidSafetyLevel` is below the active version's (`KidSafetyLevelLoweredError`); only the TUI's `/policy` and the policy file lower it (`policy-change-guard.spec.ts`, `policy-commands.spec.ts`, `host-owner.tools.spec.ts`).
- Locale values used in filesystem paths must be validated as safe path segments.

## Story vs Mechanics

- The GM may narrate and improvise.
- The GM may not silently mutate durable mechanics or canon.
- Durable mechanics and state changes must flow through deterministic tools.
- The GM never picks what the dice show. No tool input takes a seed: every roll draws its seed from checks' port `DiceSeeds`, which `ChecksModule` binds to `CryptoDiceSeeds` (`randomInt` from `node:crypto`), and no option, flag or environment variable of an app replaces it; only specs override it (`FixedDiceSeeds`). Every roll is logged with its seed, its result and its turn: a resolution in `resolution_resolved`, with the visibility of its roll and target, and a free roll (`roll_dice`) in `dice_rolled`, for the owner's audit (`owner_audit`), so `/audit` and `/explain-turn` show every free roll and a reroll among them. `roll_dice` therefore writes, and an external GM's call of it outside a turn opens an implicit turn (`roll-dice.handler.spec.ts`, `tool-providers.turn-events.spec.ts`, `golden-session.spec.ts`).
- `scene.openThreads` remain ephemeral scene framing.
- Durable narrative state must flow through the semantic mutations of the narrative tools (relationships, consequences, threads, refs), not freeform recap text or arbitrary patches.
- Core resolution must not consult narrative tables directly in `v1`; narrative-to-mechanical influence must stay explicit and auditable.
- A campaign has at most one active relationship of a kind between the same endpoints. A retired or superseded relationship keeps its row, its status, its summary and its values; only its promotion can still change, through `promote_narrative_state`. `upsert_relationship_state` with its kind and endpoints starts a new relationship next to it (`UpsertRelationshipStateHandler`), and the partial unique index `idx_relationship_states_one_active_per_key` refuses a second active one.

## Rules Retrieval

- Indexed rules must be queried in a pack-scoped way.
- One campaign must not retrieve rules from another system's indexed pack.

## Persistence

- SQLite is the source of truth for session and campaign state.
- Event-log visibility must be durable.
- `/audit` must not depend on a short recent-event window.
- Turn explanations must remain linked to the recorded turn and policy version.
- Every event a tool appends during a GM turn carries that turn's id and policy version. `EventLogRepository.append` takes the visibility and the turn as required options, so a handler passes `session.turn`, and only an event that by its nature belongs to no turn (the session's opening and wrap-up, a policy change, a campaign draft) writes `turn: undefined`. `libs/play/src/application/tool-server/tool-providers.turn-events.spec.ts` calls every tool in one GM turn and checks that all their events carry it. The turn travels in memory, never through a file: the GM's tools run in the process that holds the live session, and the session value reads its turn in progress (`LiveSessionRuntimes`). The MCP server process holds the live session its client opened, which an external GM drives (next point).
- In a session an external GM drives, such as the session an MCP client opens with play's host tools (`open_session`, design doc 6.5), every event of a tool that writes carries a turn that is in progress while the event is written: each call runs as one turn change, which opens an implicit turn first when no turn is in progress (`OpenImplicitTurnCommand`), and no turn begins or ends while the call runs (`ExternalGmToolRegistries` and `TurnChanges`, pinned by `external-gm-tool-registries.spec.ts`). A read-only tool (`@Tool({ readOnly: true })`, the set pinned in `tool-providers.spec.ts`) changes nothing, so its call outside a turn opens none; the one entry such a tool logs, `rules_lookup`, then carries no turn (`tool-providers.turn-events.spec.ts`). A live session holds at most one turn in progress and at most one begun step of its opening or wrap-up, and its turn changes run one at a time, so concurrent calls never leave a turn that nothing ends. No turn starts in a session that ended. The internal GM runs every turn inside a turn it began and never opens an implicit one. An MCP client's model begins and completes its turns with play's host tools (`begin_turn`, `complete_turn`), so the mechanics it runs between them carry the begun turn; the host-mode golden session (`apps/mcp-server-e2e/src/golden-session.spec.ts`) checks that every event of a tool that writes carries its turn, outside the opening's and the wrap-up's own entries and a read-only lookup outside a turn.
- A turn or a step of the opening or wrap-up that a stopped process left in progress ends when its session next opens: the session's first open in a process abandons every turn of it still in progress, which is marked `failed` and logs `turn_abandoned` in itself for `/audit` and `/explain-turn`, and closes a step the log leaves begun with `session_opening_abandoned` or `session_wrap_up_abandoned` (`CloseAbandonedProgressCommand` in play, `AbandonTurnsInProgressCommand` in audit, pinned by `close-abandoned-progress.handler.spec.ts`). A later open of the session in the same process closes nothing, so it never ends what a live session of that process has in progress.
- Hidden mechanics stay auditable per session and per turn: `/audit` lists a session's structured explanations and the hidden events no explanation covers, and `/explain-turn` lists the same for one turn, through one merge (`ownerAuditOf` in `libs/audit/src/domain/owner-audit.ts`). Each entry of a turn shows the turn's id, which `/explain-turn` takes. An MCP client gets the same from the owner's tools `get_owner_audit` and `explain_turn`. In MCP mode a hidden result is hidden from the player by convention only: the GM protocol and the turn tools' descriptions tell the client's model not to reveal it. The server marks the result's text copy for the model only (`hidesResult`, `annotations.audience`), but the structured copy (`structuredContent`, which the MCP SDK requires for a tool with an output schema) carries the same result unmarked, and a client may show either; the visibility metadata is persisted as in the TUI.
- Each progression record kind has one zod payload schema (`libs/combat/src/domain/progression-record.types.ts`). Records are validated when they are appended and again when they are read back, so a record that does not match its kind fails instead of being coerced.

## Filesystem Safety

- `campaignId`, `sessionId`, `systemModuleId`, `systemModuleVersion`, and locale-derived segments must not be used as raw path fragments without validation or containment.
- Module `examples/` are authoring-only assets and must not affect normal runtime boot. The code structure keeps them out, not a flag: the `module:check` checker and example loading and validation live in `libs/game-systems/src/application/authoring/`, the example runner lives in `libs/play/src/application/module-examples/`, which only specs import, and the module loader (`libs/game-systems/src/infrastructure/system-module.loader.ts`) has no examples section, no option to turn one on, and imports nothing from `application/authoring/`. `module:check` loads the module as runtime boot does, then validates its examples only if the module loaded.

## Testing Discipline

- Bootstrap changes require integration coverage.
- Rules repository changes require leakage and indexing coverage.
- Prompt/policy changes require loader and runtime assembly coverage.
- Audit/event-log changes require durability coverage, not only happy-path parsing.
- Narrative-state changes require packet projection, audit-linkage, and campaign-scoping coverage.
- Module-authoring changes require `module:check` and example-harness coverage, not only loader happy paths. Example validation is tested through the authoring checker (`libs/game-systems/src/application/authoring/module-check.examples.spec.ts`), and `libs/game-systems/src/infrastructure/system-module.loader.authoring.spec.ts` checks that the loader never reads `examples/`.

## Code Layout And Import Boundaries

The layout and the import rules are in `CLAUDE.md` ("Layout and Import Rules") and in `docs/architecture/design.md`: the projects and their entry points (section 1.2), which project may import which (section 1.4), and the layer rule inside a library (section 1.6). `npm run lint` enforces them:

- **Between projects:** `@nx/enforce-module-boundaries` in `eslint.config.mjs`. Every project carries one `scope:` tag and one `type:` tag in its `package.json`, and the rule's `depConstraints` say which tags may depend on which. It reads the import statements of every file in a project, specs and `testing/` included, and reports a cycle between projects with the chain of files. Lint runs through Nx, which refreshes the project graph the rule reads.
- **Entry points:** an import of another project names an entry point its `package.json` exports, and nothing imports an app or an e2e project. The `exports` maps leave any other path unresolved, so `npm run check` fails on one; lint rejects it too, through patterns in `eslint/layers.mjs` built from those `exports`, because the boundary rule skips an import it cannot resolve to a project.
- **Inside a library:** `eslint/layers.mjs` generates one `@typescript-eslint/no-restricted-imports` block per layer. It holds the direction of `domain/`, `application/`, `infrastructure/` and `presenters/` (in every library, `application/` and `presenters/` reach `infrastructure/` only through ports), no layer importing its library's `index.ts` or module files, the domain's imports of other projects (values only from the shared kernel and the shared utilities) and of packages (`zod` and `@nestjs/cqrs`), test support only in specs and `testing/` folders, and play's module example harness only in specs. It sees only static imports, not a dynamic `import()`, and leaves e2e projects to the entry-point rule alone, since they are test code throughout.
- **Pins:** `tools/architecture/src/module-boundaries.spec.ts` checks that every project has its two tags, that every tag meets a constraint, that the scopes form no cycle, that a forbidden import fails, and that deep imports and imports of apps fail. `tools/architecture/src/layers.spec.ts` lints a sample bad import of each kind, checks that no library lets `application/` or `presenters/` import `infrastructure/` and that a library's `src/` root holds only `index.ts`, module files and specs, and checks the two facts the relative-path patterns rely on: no folder inside a layer carries a layer's name, and no index or module file inside a layer has a folder next to it.
