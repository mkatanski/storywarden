# Classes And Domain Modules

The code in `apps/` and `libs/` took the shape of a NestJS app (classes, constructor injection, one module per domain) before it used the NestJS framework. The audit domain (`libs/audit/`) was the pilot. SW-65 converted the other domains, SW-66 gave them their modules, SW-67 turned the tools into classes, and SW-70 turned the three scopes into classes, which SW-83 replaced with Nest providers.

Phase 2 of the move in `docs/architecture/nest-nx-target.md` brings NestJS one library at a time. Since SW-77 the core is on Nest: `ConfigModule`, `DatabaseModule` and `AiModule` (`libs/core/`) provide the configuration, the database connection with its transaction runner, and the agent runtime, and every runtime entry point creates one application context of `PlayModule` (`libs/play/src/play.module.ts`), which imports them (see "Play And The Application Context"). Since SW-78 audit and rules, since SW-79 game-systems, since SW-80 characters, since SW-81 combat and checks, and since SW-82 campaigns and narrative are Nest modules (see "Nest Modules"), and since SW-83 play's use cases and every tool class are Nest providers: dependency injection builds the whole object graph. The app bundles and the tests compile legacy decorators with their metadata (see "Decorators"), and `@typescript-eslint/no-extraneous-class` allows the empty decorated classes that Nest modules are. Most wiring depends on run-time data, the system module a campaign is pinned to and the session id, which section 5 of that document maps onto Nest.

## Repositories, Ports, Services And Functions

**Repositories** are everything that runs SQL: the repositories and the event log. Each is a port plus an adapter:

- The port is an abstract class with abstract members only, named for its role with the `Repository` suffix (`EventLogRepository`, `TurnRepository`, `RulesRepository`), in `src/application/ports/<name>.repository.ts`, with a doc comment. Methods use method syntax (`abstract get(id: string): TurnRecord | null;`), so `unbound-method` also checks calls made through it. The types of its parameters and results sit in the port file or in `domain/`, never in `infrastructure/`. `index.ts` exports the port as a value, because it is the injection token.
- The adapter is `Drizzle<Name>Repository` in `src/infrastructure/persistence/`: `@Injectable()`, `extends` the port, calls `super()` first, injects `DrizzleDatabase` and reads `database.db` in its constructor, and marks each member `override`. The library's Nest module binds the port to it with `useClass`. Phase 3 moved every library's adapters to Drizzle (SW-86 to SW-90). Section 8.2 of `docs/architecture/nest-nx-target.md` ("Repositories on Drizzle") has the conventions.

**Ports** that a consumer owns to break a cycle (see "Depending On Another Domain") sit in its library's `src/application/ports/`, as interfaces until a Nest provider stands for them. The ports a Nest provider stands for are abstract classes, so that they are injection tokens: the repository ports above, `AgentRuntime` (`libs/core/src/ai/agent-runtime.port.ts`), `GameDatabase`, `DrizzleDatabase` and `TransactionRunner` (`libs/core/src/database/`). Their adapters extend them (`DrizzleEventLogRepository`, `CodexRuntime`, `SqliteGameDatabase`, `SqliteDrizzleDatabase`, `DrizzleTransactionRunner`): `@typescript-eslint/no-unsafe-class-instance-assignment` rejects any other value where an instance of the abstract class is expected, an object literal or an instance of a class that only `implements` it included.

**Services** are every other class with dependencies. A service is a plain class named by its role (`NarrativeInfluenceService`, `ProgressionSideEffects`), with no interface and no prefix:

- Where a named type for the service exists (`RecoveryStateService`, `CharacterStateProjectionService`), the class takes that name and the type goes away.
- A service is an `@Injectable()` singleton, and `index.ts` exports it as a value, because Nest injects it by its class. What it took from a campaign or session scope is a parameter of each method that reads it: a `CampaignContext` or `SessionContext` (`@storywarden/shared/domain`), which carry only identity. It reads the pinned module's definitions through its library's system port at the call (`this.systems.get(campaign.system)`), other data derived from the pin through a port as well (characters' `CharacterRulesLookups` serves the advancement and legality lookups of a pin), and data only one call uses as an input of that call (`docs/architecture/nest-nx-target.md`, section 5.2).

**Things built once from configuration** are a class when they hold state and behavior (`NarrativeKindCatalog`, `CharacterSchemaValidator`, game-system's `ModuleDiagnosticsSink`), and a function when they are pure.

**Functions stay functions** when they hold no dependencies: `collectOwnerAuditEntries`, `buildTurnExplanationDossier`. These `create*` functions are not factories of a service and keep their names: `createCampaign` (a repository command), `createSeededRandom` (returns a random source), `createRulesPackFromModule` and `createModuleDiagnostic` (build data), `createDnd5eSrdV1DefaultLookup` (provider data, in `libs/plugins/dnd5e-srd-v1/src/`), and `createCharacterSchemaValidator`, which reads the schema file and then returns `new CharacterSchemaValidator(…)`, because a constructor does no I/O.

```ts
// libs/audit/src/application/ports/event-log.repository.ts
/** The append-only log of everything that happened in a session, with each entry's visibility. */
export abstract class EventLogRepository {
  abstract append(
    sessionId: string,
    kind: string,
    payload: unknown,
    visibility?: Visibility,
    metadata?: EventMetadata
  ): number;
  abstract listRecent(sessionId: string, limit?: number): AuditEventEntry[];
  abstract listOwnerAudit(sessionId: string): AuditEventEntry[];
}

// libs/audit/src/infrastructure/persistence/drizzle-event-log.repository.ts
@Injectable()
export class DrizzleEventLogRepository extends EventLogRepository {
  private readonly db: DrizzleDb;

  constructor(database: DrizzleDatabase) {
    super();
    this.db = database.db;
  }

  override listRecent(sessionId: string, limit = 20): AuditEventEntry[] {
    return selectRows(
      this.db
        .select(EVENT_COLUMNS)
        .from(eventLog)
        .where(eq(eventLog.sessionId, sessionId))
        .orderBy(desc(eventLog.id))
        .limit(limit),
      eventRow
    ).map(toAuditEventEntry);
  }
  // …
}
```

## Constructors

- Up to 3 dependencies: positional `private readonly` parameter properties. A parameter used only inside the constructor is a plain parameter.
- More than 3, or two of the same type: one named deps object, `<Class>Deps`, passed as the one parameter and stored as `private readonly deps` or copied into fields. An existing input type is renamed to it. Combat's `ProgressionCommitterDeps` has five.
- An `@Injectable()` class is the exception: Nest injects each parameter by its class or port, so it takes them positionally however many there are, as parameter properties. `CampaignSheets` takes ten.
- Fields are assigned in the constructor body. A field initializer cannot read a parameter property: with `useDefineForClassFields` (our ES2023 target) it runs first, and `tsc` reports TS2729.
- A constructor may validate and build lookup maps (pure computation, no I/O), such as the kind maps of narrative's `NarrativeKindCatalog`. A singleton that reads a campaign's definitions looks them up per call instead, in the definitions of the call's pin, as checks' `GetCheckProfileHandler` finds a profile.
- A class that needs I/O before it can be built gets a factory that does the I/O and then calls `new`: the function `createCharacterSchemaValidator` reads its schema file, and the static `SqliteGameDatabase.open`, which `DatabaseModule` calls, opens and migrates the database.
- Function-typed parameters are allowed for values read at each call (the turn a session context reads, `readTurn`) and for values adapted in one expression. Every other dependency is an object.
- Helpers that do not use `this` are module-level functions (`toAuditEventEntry`), not methods.

From `libs/characters/src/application/state/recovery-state.service.ts`:

```ts
@Injectable()
export class RecoveryStateService {
  constructor(
    private readonly systems: CharactersSystemSource,
    private readonly states: RuntimeSubjectStateRepository,
    private readonly transaction: TransactionRunner
  ) {}

  applyRecovery(campaign: CampaignContext, input: ApplyRecoveryInput): RecoveryApplicationResult {
    return this.recover(campaign, input).result;
  }
  // …
}
```

## File Names

- A file name carries its role as a NestJS suffix, `<name>.<role>.ts` in kebab-case (`start-combat.handler.ts`, `drizzle-turn.repository.ts`, `combat.tools.ts`, `combat.types.ts`). The list of roles is closed (`docs/architecture/nest-nx-target.md`, section 3.1); a file with another role is named after its main class (`combatant-remover.ts` holds `CombatantRemover`). Each library's phase 2 issue renamed its classes to match their files, so `drizzle-checkpoint.repository.ts` holds `DrizzleCheckpointRepository`.
- A library's Nest module lives at the root of its `src/`, in `<library>.module.ts` (`libs/audit/src/audit.module.ts`). An app's root module sits next to its `main.ts`, as `<app>.module.ts` (`apps/tui/src/tui.module.ts`).
- Collaborators of a split class live in a folder named after the class's file (`drizzle-turn-repository/`), with files named by responsibility.

## Splitting A Large Class

- Split a class only when it would pass the 400-line limit; a small repository stays one class. Split it by responsibility into collaborator classes, not into one class plus free functions that take a `*Deps` object.
- Two levels at most: the class and its collaborators. A collaborator owns its queries and does not delegate further: it never constructs collaborators of its own. The main class may still hand one collaborator to another (`DrizzleRulesRepository` hands its `CompendiumLookup` to `RelatedRecords` and `PlayBundleBuilder`), so a call may run three deep.
- The main class builds its private collaborators itself and may hand one to another. Private collaborators need no interface. A collaborator that two classes of the module share, or that a test must replace, is built by the module and injected.
- Never spread a class instance: its methods live on the prototype, so the spread drops them. Spread only plain objects, such as dispatch tables of arrows.

| Class                                | Folder                                   | Collaborators                                                                                                                                                                               |
| ------------------------------------ | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DrizzleTurnRepository`              | `drizzle-turn-repository/`               | `TurnQueries`, `TurnCommands`                                                                                                                                                               |
| `DrizzleCombatStateRepository`       | `drizzle-combat-state-repository/`       | one per table: `SessionStateTable`, `ElapsedStateTable`, `CounterStateTable`, `EncounterStateTable`, `CombatantStateTable`, `CombatantSlotStateTable`, `TravelStateTable`, `RestStateTable` |
| `DrizzleRelationshipStateRepository` | `drizzle-relationship-state-repository/` | `RelationshipStateQueries`, `RelationshipStateCommands`, sharing their columns through `rows.ts`                                                                                            |
| `DrizzleCombatSessionRepository`     | `drizzle-combat-session-repository/`     | `detachedCombatants`, which finds the combatants characters removed from the read model, and `writeReadModelChanges`, which writes the rows a batch of new events changes                   |

- `DrizzleCombatStateRepository` keeps one flat API (`getEncounter`, `replaceCombatants`, …) with one-line methods that delegate to its table fields, so its callers see one repository. `ElapsedStateTable` and `CounterStateTable` share `inSessionScopes`, the condition that a scope belongs to a session.
- Combat's fourteen command handlers share one collaborator, `CombatChanges` in `application/commands/`, which runs a change of a session's combat: load, the domain method the handler passes, save, side effects, event log, snapshot, in one transaction (`docs/architecture/nest-nx-target.md`, section 7.4 and the SW-92 note in section 14).
- The audit repositories keep the query and command split they had before the pilot; each one would also fit in one class.

```ts
@Injectable()
export class DrizzleTurnRepository extends TurnRepository {
  private readonly db: DrizzleDb;
  private readonly queries: TurnQueries;
  private readonly commands: TurnCommands;

  constructor(database: DrizzleDatabase) {
    super();
    this.db = database.db;
    this.queries = new TurnQueries(this.db);
    this.commands = new TurnCommands(this.db);
  }

  override start(input: StartTurnInput): StartedTurn {
    return runInTransaction(this.db, () => this.commands.start(input));
  }

  override get(id: string): TurnRecord | null {
    return this.queries.get(id);
  }
  // …
}
```

## Transactions

- Keep every transaction boundary exactly where it is. A collaborator may call `runInTransaction` itself. For example, the campaign repository runs a campaign insert and the seed of its policy version in one transaction, and the seed nests a policy sync as a savepoint; the converted class must do the same.
- A class that runs SQL wraps its work in `runInTransaction(this.db, () => …)` from `@storywarden/core/database`, where `this.db` is its connection or its Drizzle client: both run on the one connection, so their statements share the transaction. A nested call becomes a savepoint. A Drizzle adapter does not use Drizzle's own `db.transaction`, whose statements must go through the `tx` handle it passes. Never call `db.transaction(work)` directly: it only builds a wrapper, and a forgotten trailing `()` does nothing, silently.
- A class that runs no SQL never sees `GameDb` or `DrizzleDb`. If it needs a transaction across several repositories, it receives a `TransactionRunner` and calls `transaction.run(() => …)`. The runner is an abstract class (`libs/core/src/database/transaction-runner.ts`) whose `run` takes only synchronous work: a callback that returns a promise does not compile, because writes after an `await` would land outside the transaction. `DatabaseModule` provides it, as `DrizzleTransactionRunner` over `runInTransaction`, next to the connection and the Drizzle client, and every service and tool that needs it injects it; it rolls back work forced through a cast that returns a promise.
- In SW-65, `TransactionRunner` replaced `RecoveryTransactionRunner`, `CadenceServiceInput.transaction`, the characters service's `options.transaction` and the tool context's `ToolTransactionRunner`; SW-77 turned it from a function type into the abstract class.
- Specs pass `transactionRunnerOn(db)` for a connection they opened, or a `PassThroughTransactionRunner` when the writes go to fakes (`@storywarden/core/testing`).

## Decorators

- Legacy decorators with metadata: `tsconfig.base.json` turns on `experimentalDecorators` and `emitDecoratorMetadata`, because Nest injects by the parameter types they record, and TypeScript compiles every decorator of a project in one mode. Oxc compiles them, in the app bundles (rolldown) and in the tests (Vitest on Vite 8); `tsc` only type-checks.
- A method decorator runs once, when its class is defined, and receives the class's prototype. A decorator that must find the methods it decorates records them on the prototype and binds them to each instance later.
- The one decorator is `@Tool` (`libs/core/src/mcp/tool.decorator.ts`; see "Tools"). `toolsOf(instance)` binds each recorded method to the instance, never hands out the bare method, so `unbound-method` has nothing to report:

```ts
definitions.push((instance) => {
  // … `isInstance(instance)` narrows it to the decorated class
  return {
    name: options.name,
    // …
    isAvailable: (registryOptions) => options.isAvailable?.(registryOptions) ?? true,
    invoke: (rawInput, session) =>
      invokeTool(options, rawInput, (input) => method.call(instance, input, session))
  };
});
```

- No `@Transactional`. We looked at the 13 `db.transaction` calls in 6 repositories, and the decorator is not worth it:
  - It must read the database from `this`, so `db` would have to be public. Typed against a `private` `db`, the decorator does not compile (TS1241).
  - It wraps whole methods only, while services and tools wrap part of a method.
  - It saves no lines (one decorator line instead of one `runInTransaction` line) and hides the transaction from the method body.

## Nest Modules

A library has one Nest module, `<Context>Module` in `src/<library>.module.ts`. It binds each port to its adapter, provides its services and tool classes, and exports the ports, services and tool classes other libraries use; `DatabaseModule` is global, so the adapters get `DrizzleDatabase` or `GameDatabase` without an import. `PlayModule` imports it (see "Play And The Application Context"). Its module spec compiles it with `Test.createTestingModule` on an in-memory `DatabaseModule`, next to a small `@Injectable()` consumer in the testing module's `providers` that injects every exported port. `moduleRef.get` also finds a provider the module does not export, so only that consumer proves the exports: a missing one fails the compile with "Nest can't resolve dependencies".

```ts
@Module({
  providers: [
    { provide: EventLogRepository, useClass: DrizzleEventLogRepository },
    { provide: TurnRepository, useClass: DrizzleTurnRepository },
    { provide: ExplanationRepository, useClass: DrizzleExplanationRepository },
    StartTurnHandler,
    RecordGmResponseHandler,
    CompleteTurnHandler,
    FailTurnHandler,
    GetOwnerAuditHandler,
    GetTurnExplanationHandler
  ],
  exports: [EventLogRepository, ExplanationRepository]
})
export class AuditModule {}
```

A converted context (section 7.7 of `docs/architecture/nest-nx-target.md`) also lists its command and query handlers, which the root module's `CqrsModule` finds when the application bootstraps; it exports none of them, only the ports other modules inject.

| Module                                       | Binds                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AuditModule`                                | `EventLogRepository` → `DrizzleEventLogRepository`, `TurnRepository` → `DrizzleTurnRepository`, `ExplanationRepository` → `DrizzleExplanationRepository`, the handlers of the four turn commands and the two audit queries; exports the event log and explanation ports                                                                                                                                         |
| `RulesModule`                                | `RulesRepository` → `DrizzleRulesRepository`, the handlers of the two rules commands and the four compendium queries, and `RulesTools`; imports `AuditModule`; injects `RulesSystemSource`                                                                                                                                                                                                                      |
| `CharactersModule`                           | the seven repository ports to their `Drizzle*` adapters, `CharacterSchemas`, `CharacterCreationConfigs` and `CharacterSheetFiles` to their `FileSystem*` adapters, the services and the seven tool classes; imports `AuditModule` and `RulesModule`                                                                                                                                                             |
| `CombatModule`                               | `CombatStateRepository` → `DrizzleCombatStateRepository`, `ProgressionRepository` → `DrizzleProgressionRepository`, `CombatSessionRepository` → `DrizzleCombatSessionRepository`, `ProgressionSideEffects`, `CombatChanges`, the fourteen command handlers and the state query's handler, `CombatantRemover` and `CombatTools`; imports `AuditModule` and `CharactersModule`; exports the remover and the tools |
| `ChecksModule`                               | `CheckSubjects`, the profile query's and the four resolve commands' handlers, `DiceTools` and `ChecksTools`; imports `AuditModule` and `CharactersModule`; exports the tools                                                                                                                                                                                                                                    |
| `CampaignsModule`                            | the five repository ports to their `Drizzle*` adapters, `CampaignPolicyFiles` to `FileSystemCampaignPolicyFiles`, the policy, studio and checkpoint services and `SceneTools`; imports `AuditModule` and `CharactersModule`                                                                                                                                                                                     |
| `NarrativeModule`                            | the five repository ports to their `Drizzle*` adapters, the ref resolver, the kind catalogs, the state store, the influence service, the seven commands' and two queries' handlers and the two narrative tool classes; imports `AuditModule`, `CampaignsModule` and `CharactersModule`; exports the ports, the influence service and the tools                                                                  |
| `GameSystemsModule.forRoot({ systemsRoot })` | `GameSystemsOptions` (the systems root), `BuiltInAdvancementProviders` (also as characters' `AdvancementProviders`, for its own handlers), `GameSystemRegistry` (also as `SystemModuleCatalog`), `ModuleInspector` → `FileSystemModuleInspector`, and the handlers of the three module queries; exports the options, the providers, the registry and the inspector                                              |

`GameSystemsModule` is configured with the systems root each entry point resolves, so it is a dynamic module. `PlayModule` imports the one `GameSystemsModule.forRoot(...)` it builds and hands the same module to `ContextPortsModule.forRoot(gameSystems)`, which binds the ports that a context module injects and another context implements (`docs/architecture/nest-nx-target.md`, section 5.4): `AdvancementProviders` to `BuiltInAdvancementProviders`; `CharactersSystemSource`, `CombatSystemSource`, `ChecksSystemSource`, `NarrativeSystemSource` and `RulesSystemSource` to game-systems' adapters over the registry (`RegistryCharactersSystemSource`, `RegistryCombatSystemSource`, `RegistryChecksSystemSource`, `RegistryNarrativeSystemSource`, `RegistryRulesSystemSource`); `CharacterRulesLookups` to `RegistryCharacterRulesLookups`, or to the lookups `PlayModule` is given (specs pass their own through the entry points' `characterRulesLookups` option); and `CombatantRemoval` to combat's `CombatantRemover`, with `useExisting`, which is why it imports `CombatModule` too. Importing the same module twice keeps one instance of each provider. A module spec provides those ports itself, with `CharactersPortsModule.forSpec(...)` (which also binds the rules system source of the `RulesModule` that `CharactersModule` imports, because a library that imports characters may not import rules), `RulesPortsModule.forSpec(...)`, `CombatPortsModule.forSpec(...)`, `ChecksPortsModule.forSpec(...)` and `NarrativePortsModule.forSpec(...)` from the libraries' `testing` entry points. `GameSystemRegistry.get(pin)` loads and validates a pinned module once per process; `installed()` lists the pins under the systems root, and `list()` loads every installed module through the same cache.

## Public API

Before phase 2, a library had a hand-written domain module per scope, which the scope classes built with `new`; SW-82 replaced the last of them, so each library now has one Nest module (see "Nest Modules").

A library's `src/index.ts` exports its Nest module, the ports and the injectable services (as values, because they are injection tokens), the data types, pure functions and the tool classes; never a `Drizzle` adapter class. Its `src/testing/index.ts`, the `@storywarden/<library>/testing` entry point, exports the adapter classes and anything else that only specs in other projects need: a spec elsewhere constructs `DrizzleEventLogRepository` from `@storywarden/audit/testing` on `drizzleDatabaseOn(db)` from `@storywarden/core/testing`, and a spec inside the library imports the class's file.

## Play And The Application Context

There are no scope objects. Every provider is a singleton of the application context and takes the campaign or session of each call as a value: a `CampaignContext` or `SessionContext` from `@storywarden/shared/domain`, which carry only identity (`docs/architecture/nest-nx-target.md`, sections 5.1 and 5.2). Repositories take campaign and session ids as method arguments.

`libs/play/src/application/play-contexts.ts` builds the two values: `campaignContextOf(campaign)` from a campaign row, and `sessionContextOf(campaign, sessionId, readTurn)`, whose `turn` is a getter over `readTurn`, read at each access. The live session reads the turn of the GM turn in progress; the MCP server process reads the turn context file. A tool or service that ignores the turn never reads it, so with a corrupt turn context file the tools that need no turn still answer (`apps/mcp-server/src/session-tools.corrupt-turn-context.spec.ts`), and an event carries the turn in progress when it is appended.

`PlayModule` (`libs/play/src/play.module.ts`) is the root module of the runtime. It imports the core modules, every context module, `GameSystemsModule.forRoot({ systemsRoot })` and `ContextPortsModule` (see "Nest Modules"), and provides play's own providers and the handlers of play's commands and queries. It exports the game systems module, `ToolRegistries`, `SessionStartup` and `TurnContextFiles`, which the MCP server's root module injects:

| Provider              | File in `libs/play/src/application/`    | Does                                                                                                                     |
| --------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `StorywardenService`  | `storywarden/storywarden.service.ts`    | the facade's operations: system and campaign listings, campaign creation, onboarding and session opening                 |
| `LiveSessions`        | `live-session/live-sessions.ts`         | opens a live session: dispatches `OpenLiveSessionCommand`, then builds its handle with `SessionHandles`                  |
| `SessionHandles`      | `live-session/session-handle.ts`        | the typed `SessionHandle`, whose operations dispatch commands and queries with the session value the live session opened |
| `LiveSessionRuntimes` | `live-session/live-session-runtimes.ts` | the in-memory part of each live session (its GM and the GM turn in progress), keyed by its session value                 |
| `SessionStartup`      | `live-session/session-startup.ts`       | dispatches the indexing of the pinned rules pack, then the repair and reconciliation of the session's characters         |
| `CharacterHandles`    | `characters/campaign-characters.ts`     | the `CampaignCharacters` handle of a campaign, with or without a session, over the characters commands and queries       |
| `ToolRegistries`      | `tool-server/tool-registries.ts`        | the registry over every tool provider in `TOOL_PROVIDERS` order, per `turnContextAvailable` (see "Tools")                |
| `PromptBundles`       | `ports/prompt-bundles.port.ts`          | the campaign's prompt fragments; bound to `FileSystemPromptBundles`                                                      |
| `TurnContextFiles`    | `ports/turn-context-files.port.ts`      | the turn context file the GM writes and the MCP server process reads; bound to `FileSystemTurnContextFiles`              |

Play's commands and queries, in `commands/` and `queries/` (section 7.7 of `docs/architecture/nest-nx-target.md`), are the flows play orchestrates across the contexts; for an operation another context already has a command or query for, the facade dispatches that one:

| Command or query           | Does                                                                                                                                          |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `OpenLiveSessionCommand`   | ensures the campaign and session, drains the pending influences, runs the startup step, opens the GM and registers the live session's runtime |
| `NarrateOpeningCommand`    | the session opening or resume briefing, with its `session_opening_*` events                                                                   |
| `PlayTurnCommand`          | the GM turn flow (section 7.6): start, player input, context, the GM with its tools, response, influences, recap, complete or fail            |
| `WrapUpSessionCommand`     | the wrap-up narration, then the end of the session; a closed session resolves `already_ended`                                                 |
| `DraftCampaignCommand`     | the draft agent, the campaigns `WriteCampaignDraftCommand`, and `campaign_drafted`                                                            |
| `ExplainTurnQuery`         | the campaign's active policy version, then audit's `GetTurnExplanationQuery`                                                                  |
| `GetRuntimeResourcesQuery` | the pinned module, the active policy and the GM's prompt bundle of a campaign, as they are now                                                |
| `GetTurnContextQuery`      | the GM context of a turn, with the rules sections that match the player's input                                                               |
| `GetLifecycleContextQuery` | the GM context of the session's opening or wrap-up                                                                                            |

- The helpers the handlers and handles share (the GM context sections, the session policy) stay functions that take one deps object: they hold no state of their own, and a handler or provider passes them its injected collaborators.
- Constructors do no I/O (see "Constructors"). The application context opens and migrates the database: `DatabaseModule` calls `SqliteGameDatabase.open` in a factory, which closes the connection again when a migration throws, and closes it in `onModuleDestroy` when the context closes; closing the context twice is safe. `PlayModule` builds the agent runtime before the database opens, because Nest closes nothing when a provider fails at bootstrap.
- One process creates one application context. The TUI creates it from its root module, `TuiModule` (`apps/tui/src/tui.module.ts`, which imports `PlayModule.forRoot` with the TUI's environment and paths), takes the facade from it (`StorywardenService.open()`), and closes it when the TUI exits, on a forced exit, and on SIGTERM, SIGHUP or SIGINT; every onboarding handle, session handle and studio of the facade shares the context and its agent runtime. module-check creates one of `ModuleCheckModule` (`apps/module-check/src/module-check.module.ts`: game-systems alone, no database). The MCP server process creates the context of its own root module, `McpServerModule.forSession(args)` (`apps/mcp-server/src/mcp-server.module.ts`), which imports `PlayModule` on the session's database file, and closes it when Codex closes stdin, on SIGTERM, SIGHUP and SIGINT, or when the session cannot be served: its `SessionTools` checks the campaign, its pin and the session, runs the startup step and builds the session's registry, and `StdioServer` serves it with the MCP SDK. Specs create contexts through play's `testing/`, with `createPlayApplication` (`testing/play-application.ts`): `createLiveSession` (`testing/live-session.ts`), for a spec without a facade, creates a context of its own and closes it with `close()`, also when the session setup fails; `openStorywarden` opens the facade on a context of its own, whose `dispose()` closes it; and each module example runs in a context its spec creates (`inMemoryPlayContexts`). No layer imports the module files (the layer rule), so `PlayModule` can wire play's providers without an import cycle.
- `openPlayStorage(dataFile)` in `@storywarden/play/testing` builds the providers of the context libraries on a connection of their own, without an application context, for specs that seed rows or check what the code under test wrote; the spec closes it with `storage.db.close()`.
- The built-in advancement provider registry lives in `BuiltInAdvancementProviders` (`libs/game-systems/src/infrastructure/built-in-advancement-providers.ts`), a provider of `GameSystemsModule`: game-systems is the one library that imports a plugin. `AdvancementDerivedStateService` injects it through characters' `AdvancementProviders` port, and `RegistryCharacterRulesLookups` serves characters' `CharacterRulesLookups` port with the default lookup of a pinned module's provider. Every pinned module comes from the context's `GameSystemRegistry`, which also serves the characters, combat, checks, narrative and rules providers through their system sources.
- Checkpoint saving is campaigns' `SaveCheckpointCommand`, which `SceneTools` dispatches for the `save_checkpoint` tool and the session handle for its command.

## Depending On Another Domain

- **The provider exports the interface (the default).** If the consumer may import the provider (the edge is in the library constraints of `docs/architecture/nest-nx-target.md`, section 1.4, or the consumer is play), it depends on the provider's interface or service class. If the edge is missing and adding it keeps the graph acyclic, the edge is added. One contract has one name.
- **The consumer owns a port, only against a cycle.** If the provider already depends on the consumer, directly or through other domains, the consumer defines an `interface` in its library's `src/application/ports/`, named for its need, with only the methods or fields it reads. The provider's class says `implements` when its domain may import the consumer's, and otherwise matches by shape. System-specific code (the advancement providers in `libs/plugins/`) only ever implements ports.
- A repository writes only its own domain's tables. It may read other domains' tables in SQL, for joins and reference checks, without an edge: `TurnCommands` reads `sessions` and `campaigns`.

What the rule changed in SW-65:

| Before                                                                                                                                                                     | After                                                                                  | Edge                      |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------- |
| cadence `EventLogLike`                                                                                                                                                     | `Pick<EventLogRepository, 'append'>`                                                   | new: cadence → audit      |
| narrative `createNarrativeRefResolver`'s inline `characters` type                                                                                                          | `Pick<CharacterRepository, 'get'>`                                                     | new: narrative → actors   |
| narrative `createNarrativeRefResolver`'s inline `campaigns` type                                                                                                           | `Pick<CampaignRepository, 'get'>`                                                      | new: narrative → campaign |
| cadence `EffectServiceLike`, `RecoveryServiceLike`                                                                                                                         | `Pick<EffectStateService, …>`, `Pick<RecoveryStateService, …>`                         | exists: cadence → actors  |
| campaign `CharacterSummarySource`                                                                                                                                          | `Pick<CharacterRepository, 'listSummaries'>`; checkpoint saving passes the scoped list | exists: campaign → actors |
| actors and narrative `*RepoLike`, `*ServiceLike`, `*Store` types, the resolver's inline `narrativeRefs`                                                                    | `Pick` of their own domain's interfaces and classes                                    | none                      |
| rules `RulesPackSource`, actors `AdvancementDerivedStateSystemLike`; later the advancement provider contract that the plugins implement, and the combatant removal (SW-66) | ports in `ports.ts` (game-system imports rules and actors; cadence imports actors)     | none, a cycle             |

The new edges are cadence → audit, narrative → actors and narrative → campaign. The graph stays acyclic.

SW-67 added two edges, actors → audit and narrative → audit, for the logic it moved out of the tools' support folder (see "Rules That Span Two Domains"). Like cadence and campaign, actors and narrative now record their own events in audit's event log. Audit imports no domain, so the graph stays acyclic.

SW-66 added no edge. Its ports are actors' `CombatantRemoval`, `OwnedRuntimeCollectionsLookup` and `ActorsSystem`, the advancement provider contract (moved from `actors/advancement/types.ts` to `actors/ports.ts`), and cadence's `CadenceSystem`, narrative's `NarrativeSystem` and resolution's `ResolutionSystem`.

## Rules That Span Two Domains

- The domain whose state a rule changes owns the rule, as a class with its own tests. Removing an encounter entity also removes its combatants. The combatants are combat state, so combat owns the class `CombatantRemover`. Characters removes the entity and may not import combat, so characters owns the port `CombatantRemoval`, an abstract class, and its entity service injects it. `CombatantRemover` extends the port, and play's `ContextPortsModule` binds the port to it.
- A rule that only calls two domains in sequence and owns no state belongs to the use case that runs it.
- A rule never sits in play's wiring. SW-66 gave each anonymous function that the composition root of the time filled a function-typed dependency with an owner and tests:

| Was in composition                                                             | Now                                                                               | Owner   |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- | ------- |
| `createCharacterScope`                                                         | `CharacterScope`                                                                  | actors  |
| `removeCombatantsForSubject`                                                   | `CombatantRemover`, through actors' port `CombatantRemoval`                       | cadence |
| `resolveBlueprint`                                                             | `CompendiumBlueprints`                                                            | actors  |
| `seedSubjectState` (a no-op), `clearResources`, `clearEffects`                 | the optional port `EncounterEntitySeeder` (none passed), and the two repositories | actors  |
| resolution's `getSubject`                                                      | `RuntimeSubjectSheets`                                                            | actors  |
| `listGrantedPowerRefs`                                                         | `AdvancementGrantedPowers`                                                        | actors  |
| the item and power validators, and the `ownedRuntimeCollectionsLookup` adapter | `OwnedCollectionLegality`; the lookup itself goes to `CampaignSheets` unchanged   | actors  |
| the `evaluateEffectExpiry` adapter for subjects that are not characters        | `CharacterEffectExpiry`                                                           | actors  |
| `createSystemRuntimeSupport`                                                   | the function `createDefaultAdvancementLookup`                                     | actors  |

SW-67 moved the logic of the tools' support folder that the use cases called into the domains that own it:

| Was in the tools' support folder                                                                                                                    | Now                                                                                                         | Owner     |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | --------- |
| `persistNarrativeInfluence`, `finalizePendingNarrativeInfluences`, `drainPendingNarrativeInfluencesForSession`, `discardPendingNarrativeInfluences` | `NarrativeInfluenceService` (`persist`, `finalizePending`, `drainPending`, `discardPending`), session scope | narrative |
| `appendCharacterStateReconciledEvent`                                                                                                               | `CharacterReconciliationRecorder.record`, session scope                                                     | actors    |
| `aggregateRuntimeEventVisibility`                                                                                                                   | `mostRestrictiveVisibility` in `libs/shared/src/domain/visibility.ts`                                       | shared    |

- The pending influences are narrative state, and finalizing one turns it into the narrative influence's record. So narrative owns the service, which writes the event and the explanation through audit's interfaces.
- `character_state_reconciled` records actor state. So actors owns the recorder, as cadence owns its own events.
- The visibility precedence is a rule about `Visibility` alone, which `@storywarden/shared/domain` defines; actors and the tools both use it.
- The tools reach the two services through their constructors. The helpers that only tools use sit next to the tool classes (see "Shared Helpers" under "Tools"), and there is no support folder.

## Methods Passed As Callbacks

`@typescript-eslint/unbound-method` reports a method passed around without its object: class methods, interface methods and object-literal methods alike.

- Pass the object, typed as its interface or a `Pick` of its class, rather than one of its methods.
- Where a function is required, wrap the call in an arrow at the call site: `list: () => characterScope.listSummaries(campaign)`. Function-typed inputs and dispatch tables of arrows that call methods are fine.
- No arrow-function fields as methods, and no `.bind`. One kind of member keeps classes uniform, and only real methods can take method decorators.

## Test Fakes

- A consumer whose dependency a test fakes types it as `Pick<ServiceClass, 'a' | 'b'>`, or `Pick<Port, …>` for a repository. An object-literal fake does not fit a class type with private members (TS2739: it lacks the private fields), and `Pick` keeps only public members.
- A fake is an object literal annotated with that type:

```ts
const eventLog: Pick<EventLogRepository, 'append'> = {
  append() {
    // …
  }
};
```

- No `as` casts to make a fake fit, and no subclasses of the real classes. A test of a class constructs it directly: `new DrizzleEventLogRepository(drizzleDatabaseOn(db))`.
- An `@Injectable()` service types each dependency as its class or port, because Nest injects it by that type, so its spec cannot pass a literal: `no-unsafe-class-instance-assignment` rejects it. The spec builds the real collaborators on an in-memory database, a small subclass of a port where it needs a fake one (a port is abstract, and its fake is one more adapter), and replaces one method of a real instance with `vi.spyOn` where it checks a call. characters' `testing/` has the pieces: `StaticCharactersSystemSource` and `charactersSystem` for the pinned module, `StaticAdvancementProviders`, `StaticCharacterRulesLookups` for the lookups a spec sets, `charactersCampaign` and `charactersSession` for the contexts, and `createCharacterProviders` for all of the module's providers at once. Combat's and checks' `testing/` have `StaticCombatSystemSource` and `StaticChecksSystemSource`, and checks' `openChecks` builds its command and query handlers on real buses over the profiles and subject sheets a spec hands in (`docs/architecture/nest-nx-target.md`, section 7.7); campaigns' and narrative's `testing/` have `createCampaignProviders`, `createNarrativeProviders` and `StaticNarrativeSystemSource`, and narrative's `openNarrative` builds its handlers on real buses over an in-memory database.

## Tools

The deterministic tools are grouped into classes by area, one area per file, in the `src/presenters/mcp/` folder of the library that owns the area. A tool class is an `@Injectable()` provider of its library's module, which exports it: a service whose methods are tools. Only the `presenters/mcp/` folders import the decorator and the shared tool schemas from `@storywarden/core/mcp`; play's tool server imports only the registry.

The classes, in registration order:

| Class                     | Library            | File in `src/presenters/mcp/`  | Tools |
| ------------------------- | ------------------ | ------------------------------ | ----- |
| `DiceTools`               | `libs/checks/`     | `dice.tools.ts`                | 1     |
| `RulesTools`              | `libs/rules/`      | `rules.tools.ts`               | 5     |
| `CharacterTools`          | `libs/characters/` | `character.tools.ts`           | 3     |
| `SceneTools`              | `libs/campaigns/`  | `scene.tools.ts`               | 4     |
| `OwnedItemTools`          | `libs/characters/` | `owned-item.tools.ts`          | 3     |
| `PowerTools`              | `libs/characters/` | `power.tools.ts`               | 3     |
| `EncounterEntityTools`    | `libs/characters/` | `encounter-entity.tools.ts`    | 2     |
| `RuntimeStateTools`       | `libs/characters/` | `runtime-state.tools.ts`       | 4     |
| `EffectTools`             | `libs/characters/` | `effect.tools.ts`              | 4     |
| `RecoveryTools`           | `libs/characters/` | `recovery.tools.ts`            | 1     |
| `NarrativeStateTools`     | `libs/narrative/`  | `narrative-state.tools.ts`     | 7     |
| `NarrativeInfluenceTools` | `libs/narrative/`  | `narrative-influence.tools.ts` | 1     |
| `CombatTools`             | `libs/combat/`     | `combat.tools.ts`              | 15    |
| `ChecksTools`             | `libs/checks/`     | `checks.tools.ts`              | 4     |

The two narrative classes are split by responsibility so each file stays under 400 lines.

### The Class

- A tool class is an `@Injectable()` service class, and "Constructors" applies: it injects only the services, repositories and the `TransactionRunner` its tools use, one by one, typed as their classes or ports, however many there are. It holds no session: each tool method receives the session of its call.
- A context on CQRS (checks since SW-91, narrative since SW-93, campaigns since SW-95) gives its tool class the `CommandBus` or `QueryBus` instead: each tool maps its input and session to a command or query and returns the bus's promise, and the handler does the work (`docs/architecture/nest-nx-target.md`, section 7.7).
- Each tool is one method with `@Tool({ name, description, input, output })`, plus `isAvailable` when the tool is gated. Its parameters are the parsed input and the call's `SessionContext`; a tool that reads no input names the input parameter `_input`, and a tool that needs no session (`roll_dice`) leaves the second parameter out. The class's tools register in the order its methods are declared, and that order is part of the registration order.
- The schemas are module-level constants (`updateSceneStateInput`, `updateSceneStateOutput`), because the method's types name them: its parameter is `z.output<typeof xInput>` and its result `Promise<z.output<typeof xOutput>>`, written out.
- A method that does synchronous work wraps it in `promiseTry` (`libs/shared/src/util/promise-try.ts`), so a thrown error becomes a rejected promise. A tool that writes several rows runs them in one `transaction.run(…)`.
- A tool checks every character it names against characters' `CharacterScope` with the call's session (`characterScope.require(session, id)`, which throws `Character not found: <id>`), never against the repository and its own copy of the campaign coordinates.
- A tool reads `session.turn` only where it uses the turn, inside its transaction: the session's turn may be a getter over the turn context file (see "Play And The Application Context").
- A method without `@Tool` is not a tool. Use `private` methods for helpers that read the class's fields, with the session as a parameter, and module-level functions for helpers that do not.

From `libs/campaigns/src/presenters/mcp/scene.tools.ts`, a tool class on CQRS:

```ts
/**
 * The tools for the session's scene, whose updates the session's event log records, and its
 * checkpoints. Each dispatches a command or a query of the campaigns context.
 */
@Injectable()
export class SceneTools {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus
  ) {}

  @Tool({
    name: 'update_scene_state',
    description: 'Persist updates to the current scene state.',
    input: updateSceneStateInput,
    output: updateSceneStateOutput
  })
  async updateSceneState(
    patch: z.output<typeof updateSceneStateInput>,
    session: SessionContext
  ): Promise<z.output<typeof updateSceneStateOutput>> {
    const scene = await this.commandBus.execute(new UpdateSceneCommand(session, patch));

    return { ok: true as const, scene };
  }
  // …
}
```

### Shared Helpers

A helper that one class uses is a private method or a module-level function in that class's file. A helper that several areas of one library share sits in its own file next to the classes that use it, the tool classes or the command handlers, named for what it does. The schemas that every area shares are in `@storywarden/core/mcp`. There is no `support/` folder.

| File                                                                      | Holds                                                                                                                                                                                                                                    | Used by                                               |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `libs/core/src/mcp/common.dto.ts`                                         | the shared input and output schemas: non-empty strings, ids, runtime subjects, pack-scoped refs and character summaries                                                                                                                  | almost every area                                     |
| `libs/characters/src/application/runtime-subjects.ts`                     | `characterSubject`, and the scope checks `assertScopedSubject` and `assertScopedCollectionOwner` over `CharacterScope`                                                                                                                   | runtime state, effects, recovery, owned items, powers |
| `libs/characters/src/application/commands/append-runtime-state-events.ts` | the `resource_state_changed` and `effect_state_changed` events                                                                                                                                                                           | the resource, effect and recovery commands            |
| `libs/characters/src/application/commands/collection-changes.ts`          | `CollectionChanges`: a change of a character's owned collection with its audit entry, the refresh of the character's projection (`refresh-character-projection.ts`) and its recorded reconciliation, in one transaction, then the events | the owned item and power commands                     |
| `libs/narrative/src/presenters/mcp/dto/narrative.dto.ts`                  | the narrative row, ref and explanation schemas                                                                                                                                                                                           | `NarrativeStateTools`, `NarrativeInfluenceTools`      |

A schema that another area reuses stays exported from the area that owns it: `recovery.tools.ts` imports `resourceMutationSchema` from `runtime-state.tools.ts` and `removeEffectResultSchema` from `effect.tools.ts`.

### The Decorator

- `@Tool` (`libs/core/src/mcp/tool.decorator.ts`) records the method on its class's prototype when the class is defined (see "Decorators"). `toolsOf(instance)` binds the recorded methods to the instance the first time it is called for it, and lists them in declaration order, a base class's methods first.
- A tool's `invoke` is `invokeTool` (`libs/core/src/mcp/tool-contract.ts`): it parses the input, calls the method, and validates the result against the output schema. The error texts match what the MCP SDK reports for the same failures, so in-process callers and MCP callers see the same errors.
- A tool's `invoke(rawInput, session)` hands the method the session of the call.
- `Tool<I, O>(options)` returns a decorator generic in the class, and it accepts only a method of type `(input: z.output<I>, session: SessionContext) => Promise<z.output<O>>`, or one that takes fewer parameters. On any other method, and on a `static` method (whose decorator receives the class instead of its prototype, so no instance would list it), `tsc` reports TS1241 at the `@Tool` line. `libs/core/src/mcp/tool.decorator.spec.ts` pins this with `// @ts-expect-error` lines, which `npm run check` verifies.

### Availability

A gated tool passes `isAvailable`, a predicate over the registry's options (`ToolRegistryOptions`), which the registry asks once, when it is built. The one option is `turnContextAvailable`: whether the caller records the turn in progress. From `libs/narrative/src/presenters/mcp/narrative-influence.tools.ts`:

```ts
@Tool({
  name: 'record_narrative_influence',
  description: 'Record a narrative influence explanation linked to the current turn.',
  input: recordNarrativeInfluenceInput,
  output: narrativeInfluenceExplanationSchema,
  isAvailable: ({ turnContextAvailable }) => turnContextAvailable
})
```

### The Tool Providers

- `TOOL_PROVIDERS` (`libs/play/src/application/tool-server/tool-providers.ts`) lists every tool class in registration order. The registration order is the order `tools/list` returns, and `libs/play/src/application/tool-server/tool-providers.spec.ts` pins it, with and without a turn context. The `tools/list` snapshot sorts the tools by name, so it pins only their contracts.
- `PlayModule` provides `ToolRegistries` with a factory that injects the tool classes in that order, so the application context resolves each one from its context's module. Every caller of a registry gets it from there: the live session (`create({ turnContextAvailable: true })`) and the MCP server process (`SessionTools` in `apps/mcp-server/src/session-tools.ts`, with a turn context only when its arguments name a turn context file).
- `createToolRegistry(providers, options)` (`libs/core/src/mcp/tool-registry.ts`) takes tool-class instances only. It refuses an object without `@Tool` methods, checks that names are unique across all the tools, available or not, then keeps the tools that are available with `options`. Its tools take `invoke(rawInput, session)`; `registry.forSession(session)` binds them to one session, with today's `invoke(rawInput)` contract, which is what the live session's `AgentToolAccess.tools` and the MCP server serve.

```ts
{
  provide: ToolRegistries,
  // Every tool class is a provider of its context's module; the registry lists their tools
  // in `TOOL_PROVIDERS` order.
  useFactory: (...tools: ToolProvider[]) => new ToolRegistries(tools),
  inject: [...TOOL_PROVIDERS]
}
```

### Testing A Tool Class

- `libs/<library>/src/presenters/mcp/<area>.tools.spec.ts` builds its class with `new`, on real collaborators, and runs the tools through `createToolRegistry([tools], { turnContextAvailable: true }).forSession(session)`. The collaborators come from a seed: `seedRuntimeState()` (`libs/characters/src/testing/seed-runtime-state.ts`) builds every characters provider over an in-memory database, with a campaign and a session, and `openNarrative()` (`libs/narrative/src/testing/narrative-fixture.ts`) the narrative handlers on real buses, with the tool classes the testing module provides. Where a test fakes a call, it replaces the method of a real instance with `vi.spyOn`, and stubs every other method a tool could reach with `notStubbed(path)`; `createFakeEventLog()` from `@storywarden/audit/testing` is an `EventLogRepository` that keeps its appends.
- A test that needs to reach a private helper tests the layer that owns the behavior instead: the domain service, or the shared helper file (`libs/characters/src/application/runtime-subjects.spec.ts`, `libs/characters/src/application/commands/append-runtime-state-events.spec.ts`).
- A tool class whose tools dispatch commands and queries comes from a testing module with its handlers on real buses: characters' `openCharacters(seedRuntimeState())` gives the character, runtime state, effect and recovery tools, as checks' `openChecks` does (section 7.7 of `docs/architecture/nest-nx-target.md`). A test that fakes a call spies on the handler's `execute`.
- Each module spec's consumer injects the module's tool classes too, and checks the tools each lists.

### Adding A Tool

1. Add a method with `@Tool` to the class of its area, with module-level input and output schemas, at the place in the class where its tool should register. A new area is a new `<area>.tools.ts` file with its `@Injectable()` class in its library's `src/presenters/mcp/`, a provider of the library's module and exported from it and from the library's `index.ts`, and one entry in `TOOL_PROVIDERS` at its place in the registration order.
2. If the tool needs a service its class does not take yet, add it to the class's constructor, typed as its class or port; the library's module must provide or import it.
3. Add the tool's name to the registration order in `libs/play/src/application/tool-server/tool-providers.spec.ts` and its input and output fixture to `libs/play/src/testing/tool-fixtures/` (narrative outputs go to `libs/narrative/src/testing/narrative-tool-outputs.ts`), test it in its area's `<area>.tools.spec.ts`, and update the `tools/list` snapshot (see `docs/codex-runtime-notes.md`).

## Checking The Conventions

Every injected dependency is typed as an interface, a class, a `Pick` of one, a port, a data type or a function, never an inline object type or the return type of a factory. Outside specs and test support, these return nothing:

- `git grep -n "ReturnType<typeof create" -- apps libs ':!*.spec.ts' ':!*/testing/*' ':!apps/mcp-server-e2e'`
- `git grep -nE "type [A-Za-z]+(Like|Store|Source) = \{" -- apps libs ':!*.spec.ts' ':!*/testing/*' ':!apps/mcp-server-e2e' ':!libs/*/src/application/ports/*' ':!libs/core/src/ai/adapters/codex/codex-client.ts'`
