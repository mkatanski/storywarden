# Classes And Domain Modules

The code in `apps/` and `libs/` took the shape of a NestJS app (classes, constructor injection, one module per domain) before it used the NestJS framework. The audit domain (`libs/audit/`) was the pilot. SW-65 converted the other domains, SW-66 gave them their modules, SW-67 turned the tools into classes, and SW-70 turned the three scopes into classes in `libs/play/src/application/scopes/`.

Phase 2 of the move in `docs/architecture/nest-nx-target.md` brings NestJS one library at a time. Since SW-77 the core is on Nest: `ConfigModule`, `DatabaseModule` and `AiModule` (`libs/core/`) provide the configuration, the database connection with its transaction runner, and the agent runtime, and every runtime entry point creates one application context of `PlayModule` (`libs/play/src/play.module.ts`), which imports them (see "Scopes"). Since SW-78 audit and rules, since SW-79 game-systems, and since SW-80 characters are Nest modules (see "Nest Modules"); the other domain libraries still use the hand-written classes and modules below until their phase 2 issue. The app bundles and the tests compile legacy decorators with their metadata (see "Decorators"), and `@typescript-eslint/no-extraneous-class` allows the empty decorated classes that Nest modules are. Most wiring depends on run-time data, the system module a campaign is pinned to and the session id, which section 5 of that document maps onto Nest.

## Repositories, Ports, Services And Functions

**Repositories** are everything that runs SQL: the repositories, the event log, and the SQL-backed "services" (`SqliteCheckpointService`). In a library that is a Nest module (audit, rules, characters), each is a port plus an adapter:

- The port is an abstract class with abstract members only, named for its role with the `Repository` suffix (`EventLogRepository`, `TurnRepository`, `RulesRepository`), in `src/application/ports/<name>.repository.ts`, with a doc comment. Methods use method syntax (`abstract get(id: string): TurnRecord | null;`), so `unbound-method` also checks calls made through it. The types of its parameters and results sit in the port file or in `domain/`, never in `infrastructure/`. `index.ts` exports the port as a value, because it is the injection token.
- The adapter is `Sqlite<Name>Repository` in `src/infrastructure/persistence/`: `@Injectable()`, `extends` the port, calls `super()` first, injects `GameDatabase` and reads `database.connection` in its constructor, and marks each member `override`. The library's Nest module binds the port to it with `useClass`.

In the other libraries a repository is still a named `interface` at the top of its `Sqlite` class's file (`ProgressionRepository`, `CheckpointService`), which `index.ts` exports with `export type`; their phase 2 issues turn them into ports.

**Ports** that a consumer owns to break a cycle (see "Depending On Another Domain") sit in its library's `src/application/ports/`, as interfaces until a Nest provider stands for them. The ports a Nest provider stands for are abstract classes, so that they are injection tokens: the repository ports above, `AgentRuntime` (`libs/core/src/ai/agent-runtime.port.ts`), `GameDatabase` and `TransactionRunner` (`libs/core/src/database/`). Their adapters extend them (`SqliteEventLogRepository`, `CodexRuntime`, `SqliteGameDatabase`, `SqliteTransactionRunner`): `@typescript-eslint/no-unsafe-class-instance-assignment` rejects any other value where an instance of the abstract class is expected, an object literal or an instance of a class that only `implements` it included.

**Services** are every other class with dependencies. A service is a plain class named by its role (`NarrativeStateService`, `ResolutionService`), with no interface and no prefix:

- Where a named type for the service exists (`EffectStateService`, `RecoveryStateService`, `ResourceStateService`, `CharacterStateProjectionService`, `EntityInstantiationService`, `OwnedRuntimeCollectionsService`, cadence's `CadenceProjector`), the class takes that name and the type goes away.
- In a library that is not a Nest module yet, `index.ts` exports it with `export type { NarrativeStateService }`. Code outside the library can name it but not construct it (TS1362); the domain module constructs it.
- In a library that is a Nest module, a service is an `@Injectable()` singleton, and `index.ts` exports it as a value, because Nest injects it by its class. What it took from a campaign or session scope is a parameter of each method that reads it: a `CampaignContext` or `SessionContext` (`@storywarden/shared/domain`), which carry only identity. It reads the pinned module's definitions through its library's system port at the call (`this.systems.get(campaign.system)`), other data derived from the pin through a port as well, and data only one call uses as an input of that call (`docs/architecture/nest-nx-target.md`, section 5.2). characters' `CharactersCampaignContext`, which adds the lookups the campaign's caller supplies, is transitional until SW-83 and no pattern to follow.

**Things built once from configuration** are a class when they hold state and behavior (`NarrativeKindCatalog`, `ResolutionLookup`, `CharacterSchemaValidator`, game-system's `ModuleDiagnosticsSink`), and a function when they are pure.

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

// libs/audit/src/infrastructure/persistence/sqlite-event-log.repository.ts
@Injectable()
export class SqliteEventLogRepository extends EventLogRepository {
  private readonly db: GameDb;
  private readonly selectRecent: RowQuery<EventRow>;
  // …

  constructor(database: GameDatabase) {
    super();
    this.db = database.connection;
    this.selectRecent = prepareRowQuery(this.db, {
      label: 'event log',
      row: eventRowSchema,
      sql: `…`
    });
    // …
  }

  override listRecent(sessionId: string, limit = 20): AuditEventEntry[] {
    return this.selectRecent.all(sessionId, limit).map(toAuditEventEntry);
  }
  // …
}
```

## Constructors

- Up to 3 dependencies: positional `private readonly` parameter properties. A parameter used only inside the constructor is a plain parameter.
- More than 3, or two of the same type: one named deps object, `<Class>Deps`, passed as the one parameter and stored as `private readonly deps` or copied into fields. An existing input type is renamed to it. `CadenceServiceDeps` has 11.
- An `@Injectable()` class is the exception: Nest injects each parameter by its class or port, so it takes them positionally however many there are, as parameter properties. `CharacterService` takes eight and hands them to its collaborators as one `CharacterServiceDeps`.
- Fields are assigned in the constructor body. A field initializer cannot read a parameter property: with `useDefineForClassFields` (our ES2023 target) it runs first, and `tsc` reports TS2729.
- A constructor may validate and build lookup maps (pure computation, no I/O), such as the profile map of checks' `ResolutionLookup`. A singleton that reads a campaign's definitions builds such a map per call instead, from the definitions of the call's pin.
- A class that needs I/O before it can be built gets a factory that does the I/O and then calls `new`: the function `createCharacterSchemaValidator` reads its schema file, and the static `SqliteGameDatabase.open`, which `DatabaseModule` calls, opens and migrates the database.
- Function-typed parameters are allowed for scope inputs (`getEventMetadata`) and for values a module adapts in one expression (`listCharacterIds`). Every other dependency is an object.
- Helpers that do not use `this` are module-level functions (`toAuditEventEntry`), not methods.

From `libs/characters/src/application/state/recovery-state.service.ts`:

```ts
@Injectable()
export class RecoveryStateService {
  constructor(
    private readonly systems: CharactersSystemSource,
    private readonly resourceService: ResourceStateService,
    private readonly effectService: EffectStateService,
    private readonly transaction: TransactionRunner
  ) {}

  applyRecovery(
    campaign: CampaignContext,
    { subject, recoveryId, context, reasonCode }: ApplyRecoveryInput
  ): RecoveryApplicationResult {
    const recoveryDefinitions = this.recoveryDefinitions(campaign);
    // …
  }
}
```

## File Names

- A file name carries its role as a NestJS suffix, `<name>.<role>.ts` in kebab-case (`combat.service.ts`, `sqlite-turn.repository.ts`, `combat.tools.ts`, `combat.types.ts`). The list of roles is closed (`docs/architecture/nest-nx-target.md`, section 3.1); a file with another role is named after its main class (`combatant-remover.ts` holds `CombatantRemover`). Class names keep the old layout's names until phase 2, so `combat.service.ts` holds `CadenceService`.
- A domain module lives at the root of its library's `src/`, in `<library>.module.ts` (`libs/audit/src/audit.module.ts`). Scope modules live in `<library>-campaign.module.ts` and `<library>-session.module.ts`; checks has only a campaign module, in `checks.module.ts`. The campaign studio module, which stands outside the scopes, lives in `libs/campaigns/src/campaign-studio.module.ts`. The scope classes live in `libs/play/src/application/scopes/<scope>.scope.ts`.
- Collaborators of a split class live in a folder named after the class's file (`sqlite-turn-repository/`), with files named by responsibility.

## Splitting A Large Class

- Split a class only when it would pass the 400-line limit; a small repository stays one class. Split it by responsibility into collaborator classes, not into one class plus free functions that take a `*Deps` object.
- Two levels at most: the class and its collaborators. A collaborator keeps its own prepared statements as fields and does not delegate further: it never constructs collaborators of its own. The main class may still hand one collaborator to another (`SqliteRulesRepository` hands its `CompendiumLookup` to `RelatedRecords` and `PlayBundleBuilder`), so a call may run three deep.
- The main class builds its private collaborators itself and may hand one to another (`NarrativeKindCatalog` to the narrative concerns). Private collaborators need no interface. A collaborator that two classes of the module share, or that a test must replace, is built by the module and injected.
- Never spread a class instance: its methods live on the prototype, so the spread drops them. Spread only plain objects, such as dispatch tables of arrows.

| Class                          | Folder                             | Collaborators                                                                                                                                                                               |
| ------------------------------ | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SqliteTurnRepository`         | `sqlite-turn-repository/`          | `TurnQueries`, `TurnCommands`                                                                                                                                                               |
| `SqliteCadenceStateRepository` | `sqlite-combat-state-repository/`  | one per table: `SessionStateTable`, `ElapsedStateTable`, `CounterStateTable`, `EncounterStateTable`, `CombatantStateTable`, `CombatantSlotStateTable`, `TravelStateTable`, `RestStateTable` |
| `NarrativeStateService`        | `narrative-state-service/`         | one per concern: `NarrativeRefs`, `RelationshipStates`, `NarrativeConsequences`, `NarrativeThreads`, `NarrativeLifecycle`, `NarrativeStateRecords`, plus `NarrativeKindCatalog`             |
| `CadenceService`               | `combat-service/command-handlers/` | `CombatCommands`, `TimeAndTravelCommands`, `RestCommands`                                                                                                                                   |

- `SqliteCadenceStateRepository` keeps today's flat API (`getEncounter`, `replaceCombatants`, …) with one-line methods that delegate to its table fields, so its public API does not change in SW-65.
- `CadenceService` keeps its dispatch table: each commands class has a `handlers()` method that returns arrows calling its methods (`start_combat: (command) => this.startCombat(command)`), and the service spreads those tables.
- The audit repositories keep the query and command split they had before the pilot; each one would also fit in one class.

```ts
@Injectable()
export class SqliteTurnRepository extends TurnRepository {
  private readonly db: GameDb;
  private readonly queries: TurnQueries;
  private readonly commands: TurnCommands;

  constructor(database: GameDatabase) {
    super();
    this.db = database.connection;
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
- A class that runs SQL wraps its work in `runInTransaction(this.db, () => …)` from `@storywarden/core/database`. A nested call becomes a savepoint. Never call `db.transaction(work)` directly: it only builds a wrapper, and a forgotten trailing `()` does nothing, silently.
- A class that runs no SQL never sees `GameDb`. If it needs a transaction across several repositories, it receives a `TransactionRunner` and calls `transaction.run(() => …)`. The runner is an abstract class (`libs/core/src/database/transaction-runner.ts`) whose `run` takes only synchronous work: a callback that returns a promise does not compile, because writes after an `await` would land outside the transaction. `DatabaseModule` provides it, as `SqliteTransactionRunner` over `runInTransaction`, next to the connection; the app scope reads it from the application context (`AppScope.transaction`), and the campaign and session scopes pass it to each module that needs it, as a constructor parameter next to its other scope inputs.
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
    isAvailable: () => options.isAvailable?.(instance) ?? true,
    invoke: (rawInput) => invokeTool(options, rawInput, (input) => method.call(instance, input))
  };
});
```

- No `@Transactional`. We looked at the 13 `db.transaction` calls in 6 repositories, and the decorator is not worth it:
  - It must read the database from `this`, so `db` would have to be public. Typed against a `private` `db`, the decorator does not compile (TS1241).
  - It wraps whole methods only, while services and tools wrap part of a method.
  - It saves no lines (one decorator line instead of one `runInTransaction` line) and hides the transaction from the method body.

## Nest Modules

A converted library has one Nest module, `<Context>Module` in `src/<library>.module.ts`. It binds each port to its adapter and exports the ports other libraries use; `DatabaseModule` is global, so the adapters get `GameDatabase` without an import. `PlayModule` imports it, and until SW-83 the scope classes read its providers from the application context (`AppScope.fromContext`). Its module spec compiles it with `Test.createTestingModule` on an in-memory `DatabaseModule`, next to a small `@Injectable()` consumer in the testing module's `providers` that injects every exported port. `moduleRef.get` also finds a provider the module does not export, so only that consumer proves the exports: a missing one fails the compile with "Nest can't resolve dependencies".

```ts
@Module({
  providers: [
    { provide: EventLogRepository, useClass: SqliteEventLogRepository },
    { provide: TurnRepository, useClass: SqliteTurnRepository },
    { provide: ExplanationRepository, useClass: SqliteExplanationRepository }
  ],
  exports: [EventLogRepository, TurnRepository, ExplanationRepository]
})
export class AuditModule {}
```

| Module                                       | Binds                                                                                                                                                                                                                       |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AuditModule`                                | `EventLogRepository` → `SqliteEventLogRepository`, `TurnRepository` → `SqliteTurnRepository`, `ExplanationRepository` → `SqliteExplanationRepository`                                                                       |
| `RulesModule`                                | `RulesRepository` → `SqliteRulesRepository`                                                                                                                                                                                 |
| `CharactersModule`                           | the seven repository ports to their `Sqlite*` adapters, `CharacterSchemas`, `CharacterCreationConfigs` and `CharacterSheetFiles` to their `FileSystem*` adapters, and the services; imports `AuditModule` and `RulesModule` |
| `GameSystemsModule.forRoot({ systemsRoot })` | `GameSystemsOptions` (the systems root), `BuiltInAdvancementProviders` and `GameSystemRegistry`; exports the last two                                                                                                       |

`GameSystemsModule` is configured with the systems root each entry point resolves, so it is a dynamic module. `PlayModule` imports the one `GameSystemsModule.forRoot(...)` it builds and hands the same module to `ContextPortsModule.forRoot(gameSystems)`, which binds the ports that `CharactersModule` injects and other contexts implement (`docs/architecture/nest-nx-target.md`, section 5.4): `AdvancementProviders` to `BuiltInAdvancementProviders`, `CharactersSystemSource` to `RegistryCharactersSystemSource`, game-systems' adapter over the registry, and `CombatantRemoval` to combat's `CombatantRemover`, through a stopgap factory until combat is a Nest module (SW-81). Importing the same dynamic module twice keeps one instance of each provider. A module spec provides those ports itself, with `CharactersPortsModule.forSpec(...)` from `@storywarden/characters/testing`. `GameSystemRegistry.get(pin)` loads and validates a pinned module once per process; `installed()` lists the pins under the systems root, and `list()` loads every installed module through the same cache.

The rules tools are not a provider yet: `ToolsModule` builds them per session with the `RulesRepository` and the `EventLogRepository` it receives (see "The Tools Module").

## Domain Modules

In the libraries that are not Nest modules yet, a domain module is our version of `@Module({ imports, providers, exports })`. It is a class:

- **Receives** (imports) in its constructor: its scope's inputs (`GameDb` at app scope), then the modules of the domains it may import (or the providers of a converted library, typed as their ports), then one provider for each port it owns, typed as that port.
- **Builds** (providers) every class of its domain at its scope, with `new`, in the constructor. Nothing else constructs these classes, except tests.
- **Exports** public `readonly` fields, typed as interfaces for repositories and as classes for services. What it builds but does not export stays a constructor local or a private field.

The scope classes (`AppScope`, `CampaignScope`, `SessionScope`; see "Scopes") construct the domain modules; nothing else does, except tests.

What a module may contain besides `new`:

- One-expression adapter arrows, such as `listCharacterIds: () => characterScope.listSummaries(campaign).map((s) => s.id)`, and the arrows that bind a characters service to the campaign: `expireEffects: (input) => characterEffectExpiry.expireEffects(campaign, input)`.
- A ternary for an optional dependency: `scope.autoPromote ? ({ draft, markdown }) => campaign.canon.promote(…) : undefined`. No null-object classes.
- A `??` default for an optional input: `system.resolution?.profiles ?? []`, `scope.system.cadence?.definitions ?? emptyCadenceDefinitions()`.
- A call to a pure factory whose result goes straight to a constructor or into a local that a constructor receives: `buildCampaignDir(scope.dataDir, scope.campaignId)`. The function does its own checks (`buildCampaignDir` checks the id); the module only passes the result on.
- Nothing else. A branch, a loop, a `throw` or more than one expression is a rule, and so is any of the above that grows logic of its own; it goes into a named class owned by a domain or a use case.

Because a module has instance fields, `no-extraneous-class` accepts it; the rule only rejects classes that have nothing but a constructor, or only static members.

```ts
export class CadenceModule {
  readonly progression: ProgressionRepository;
  readonly cadenceState: CadenceStateRepository;
  readonly combatantRemover: CombatantRemover;

  constructor(db: GameDb) {
    this.progression = new SqliteProgressionRepository(db);
    this.cadenceState = new SqliteCadenceStateRepository(db);
    this.combatantRemover = new CombatantRemover(this.cadenceState);
  }
}
```

A library's `src/index.ts` exports the module classes, the ports (as values), the interfaces and data types, the service classes with `export type`, pure functions and the tool classes; never a `Sqlite` class. Its `src/testing/index.ts`, the `@storywarden/<library>/testing` entry point, exports the `Sqlite` classes and anything else that only specs in other projects need: a spec elsewhere constructs `SqliteEventLogRepository` from `@storywarden/audit/testing` on `gameDatabaseOn(db)` from `@storywarden/core/testing`, and a spec inside the library imports the class's file.

| Module                     | Scope    | Receives                                                                                                                                                                                                          | Exports                                                                                                     |
| -------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `CadenceModule`            | app      | `GameDb`                                                                                                                                                                                                          | `progression`, `cadenceState`, `combatantRemover`                                                           |
| `CampaignModule`           | app      | `GameDb`                                                                                                                                                                                                          | `campaigns`, `canon`, `sessions`, `policyVersions`, `checkpoints`                                           |
| `NarrativeModule`          | app      | `GameDb`                                                                                                                                                                                                          | `narrativeRefs`, `pendingNarrativeInfluences`, `relationships`, `narrativeConsequences`, `narrativeThreads` |
| `NarrativeCampaignModule`  | campaign | the campaign id, the module (as `NarrativeSystem`); `NarrativeModule`, `CharacterRepository`, `CampaignModule`                                                                                                    | `narrativeStateService`, `narrativeContextService`                                                          |
| `ResolutionCampaignModule` | campaign | the campaign's context, the module (as `ResolutionSystem`); `RuntimeSubjectSheets`                                                                                                                                | `resolutionService`                                                                                         |
| `NarrativeSessionModule`   | session  | the session id, the runner; `NarrativeModule`, `EventLogRepository`, `ExplanationRepository`                                                                                                                      | `narrativeInfluenceService`                                                                                 |
| `CadenceSessionModule`     | session  | the session id, `getEventMetadata`, the runner, the campaign's context, the module (as `CadenceSystem`); `CadenceModule`, `EventLogRepository`, `CharacterScope`, `CharacterEffectExpiry`, `RecoveryStateService` | `cadenceService`                                                                                            |
| `CampaignSessionModule`    | session  | the session id, the campaign id, the data directory; `CampaignModule`, `EventLogRepository`                                                                                                                       | `policyService`                                                                                             |
| `CampaignStudioModule`     | campaign | the campaign id, the draft generator, whether drafts go to canon; `CampaignModule`                                                                                                                                | `studioService`                                                                                             |

A module with more than three constructor parameters takes one deps object, as any class does: `{ scope, narrative, characters, campaign }`. Each campaign and session module types the loaded system module as a port of its own domain (`NarrativeSystem`, `ResolutionSystem`, `CadenceSystem`), because game-systems imports those libraries; `CampaignScope` and `SessionScope` pass the `LoadedSystemModule`, which matches each by shape. A module that uses a characters service passes it the campaign's context in an adapter arrow, so its own services keep their signatures until their library is converted.

## Scopes

| Scope    | Built once per                             | Inputs                                                                                                                                                                     | Holds                                                                                                                                          | Built by                                                                                         |
| -------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| app      | application context; a process creates one | `GameDb`, the `TransactionRunner`, the data directory, the audit and rules repositories, the game systems registry, the advancement providers and the characters providers | every repository, the event log, checkpoints, the rules index, the characters services                                                         | `AppScope.fromContext(app)`; the context also provides the AI runtime                            |
| campaign | campaign and pinned system module          | the campaign record, `LoadedSystemModule`, the caller's lookups and character suggestion                                                                                   | the campaign's context for the characters services, and what reads module definitions or is bound to one campaign: narrative state, resolution | `new CampaignScope(appScope, input)`                                                             |
| session  | session                                    | the session id, `getEventMetadata`                                                                                                                                         | the session's context (`sessionContext()`), cadence, the campaign policy, the narrative influences, the tools (`ToolsModule`)                  | `new SessionScope(campaignScope, input)`, also for the MCP server process through `tool-server/` |

- A class lives in the earliest scope whose inputs cover its constructor. If it needs the session id, session; if it needs the system module or a campaign id, campaign; otherwise app. A Nest provider needs neither: it is a singleton of the application context, which the app scope reads, and it takes the campaign or session as a method parameter.
- Repositories are always app scope. They take campaign and session ids as method arguments.
- A domain has one module per scope it has classes in: `CadenceModule` (app), `NarrativeCampaignModule` (campaign), `CadenceSessionModule` (session). A scope module receives its domain's module from the scope before.
- Each scope is a class in `libs/play/src/application/scopes/`, our version of one root module per scope: `AppScope` (`app.scope.ts`), `CampaignScope` (`campaign.scope.ts`) and `SessionScope` (`session.scope.ts`). The use cases open a campaign or session scope at run time, when a player picks a campaign or starts a session, so building one is application work and the scopes live with the use cases. There is no composition layer.
- A scope only builds the modules of its scope, in its constructor, in dependency (topological) order: every module after the modules it receives. Its public `readonly` fields are its inputs and its modules, and it receives the scope before it as its first constructor parameter, which it keeps as a field (`campaignScope.appScope`, `sessionScope.campaignScope`). From `CampaignScope`:

```ts
constructor(appScope: AppScope, input: CampaignScopeInput) {
  const { campaign, system } = input;

  this.appScope = appScope;
  // …
  this.campaignContext = {
    campaignId: campaign.id,
    system: { systemModuleId: campaign.systemModuleId, systemModuleVersion: campaign.systemModuleVersion },
    advancementDerivedStateLookup: input.advancementDerivedStateLookup,
    ownedRuntimeCollectionsLookup: input.ownedRuntimeCollectionsLookup
  };
  this.rulesPack = createRulesPackFromModule(system);
  this.narrative = new NarrativeCampaignModule({ scope: { campaignId: campaign.id, system }, … });
  this.resolution = new ResolutionCampaignModule(
    this.campaignContext,
    system,
    appScope.characters.subjectSheets
  );
}
```

- Constructors do no I/O (see "Constructors"). The application context opens and migrates the database: `DatabaseModule` calls `SqliteGameDatabase.open` in a factory, which closes the connection again when a migration throws, and closes it in `onModuleDestroy` when the context closes; closing the context twice is safe. `AppScope.fromContext(app)` reads the connection, the transaction runner, the database file, the audit and rules repositories, the game systems registry, the advancement providers and the characters providers (`characters`) from the context, and the constructor only builds the app-scope modules of the other domains on them. `openAppScope(dataFile)` in `@storywarden/play/testing` builds the same scope for specs without a context, with the SQLite adapters built on its own connection and the characters providers from `createCharacterProviders` (`@storywarden/characters/testing`). `CampaignScope` and `SessionScope` have no factory: they are built with `new`, and their construction writes nothing and indexes nothing.
- The application context owns the connection; `AppScope` has no `close()`. `transaction` is a `TransactionRunner` field, because the scopes hand it on as a scope input.
- One process creates one application context, through `createPlayApplication` (`libs/play/src/play-application.ts`), and builds one app scope on it. The facade (`openStorywarden`) creates it, every onboarding handle, session handle and studio it opens shares it and its agent runtime, and its `dispose()` closes it. `createLiveSession`, for a caller without a facade, creates a context of its own and closes it with `close()`, also when the session setup fails. The MCP server process (`openSessionToolRegistry`) and each module example create their own, and close it when they stop or a startup check fails. `PlayModule` builds the agent runtime before the database opens, because Nest closes nothing when a provider fails at bootstrap.
- Until SW-83, the scope classes build whatever is not a Nest provider yet and read the rest from the application context; each phase 2 issue moves its library into a Nest module and switches the scopes to read it (`docs/architecture/nest-nx-target.md`, section 5.7).
- The campaign studio is the one module outside the three scopes: `CampaignStudioModule` needs a campaign id and a draft generator but not the pinned system module, so the method `AppScope.createCampaignStudio(scope)` builds it on the app scope.
- The built-in advancement provider registry lives in `BuiltInAdvancementProviders` (`libs/game-systems/src/infrastructure/built-in-advancement-providers.ts`), a provider of `GameSystemsModule`: game-systems is the one library that imports a plugin. `AdvancementDerivedStateService` injects it through characters' `AdvancementProviders` port, and the app scope keeps its registry for the default advancement lookup of a pinned module's provider. Every pinned module comes from `AppScope.systems`, the context's `GameSystemRegistry`, which also serves the characters services through `CharactersSystemSource`.
- The scopes hold no use case, and from play they import only each other and `ToolsModule`. Session startup (`runSessionStartup`) and checkpoint saving (`saveSessionCheckpoint`) live in `libs/play/src/application/live-session/`. The session scope receives checkpoint saving as a scope input (`saveCheckpoint`) and hands it to the `ToolsModule`, which gives it to `SceneTools` for the `save_checkpoint` tool.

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

- The domain whose state a rule changes owns the rule, as a class with its own tests. Removing an encounter entity also removes its combatants. The combatants are cadence state, so cadence owns the class `CombatantRemover`. Characters removes the entity and may not import cadence, so characters owns the port `CombatantRemoval`, an abstract class, and its entity service injects it. `CombatantRemover` extends the port, and play's `ContextPortsModule` binds the port to it.
- A rule that only calls two domains in sequence and owns no state belongs to the use case that runs it.
- A rule never sits in a scope class. SW-66 gave each anonymous function that the composition root of the time filled a function-typed dependency with an owner and tests:

| Was in composition                                                             | Now                                                                               | Owner   |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- | ------- |
| `createCharacterScope`                                                         | `CharacterScope`                                                                  | actors  |
| `removeCombatantsForSubject`                                                   | `CombatantRemover`, through actors' port `CombatantRemoval`                       | cadence |
| `resolveBlueprint`                                                             | `CompendiumBlueprints`                                                            | actors  |
| `seedSubjectState` (a no-op), `clearResources`, `clearEffects`                 | the optional port `EncounterEntitySeeder` (none passed), and the two repositories | actors  |
| resolution's `getSubject`                                                      | `RuntimeSubjectSheets`                                                            | actors  |
| `listGrantedPowerRefs`                                                         | `AdvancementGrantedPowers`                                                        | actors  |
| the item and power validators, and the `ownedRuntimeCollectionsLookup` adapter | `OwnedCollectionLegality`; the lookup itself goes to `CharacterService` unchanged | actors  |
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
- Where a function is required, wrap the call in an arrow at the call site: `list: () => characterScope.listSummaries(campaign)`. Function-typed scope inputs and dispatch tables of arrows that call methods are fine.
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

- No `as` casts to make a fake fit, and no subclasses of the real classes. A test of a class constructs it directly: `new SqliteEventLogRepository(gameDatabaseOn(db))`.
- An `@Injectable()` service types each dependency as its class or port, because Nest injects it by that type, so its spec cannot pass a literal: `no-unsafe-class-instance-assignment` rejects it. The spec builds the real collaborators on an in-memory database, a small subclass of a port where it needs a fake one (a port is abstract, and its fake is one more adapter), and replaces one method of a real instance with `vi.spyOn` where it checks a call. characters' `testing/` has the pieces: `StaticCharactersSystemSource` and `charactersSystem` for the pinned module, `StaticAdvancementProviders`, `charactersCampaign` and `charactersSession` for the contexts, and `createCharacterProviders` for all of the module's providers at once.

## Tools

The deterministic tools are grouped into classes by area, one area per file, in the `src/presenters/mcp/` folder of the library that owns the area. A tool class is our version of a tool provider in `@nestjs/mcp`: a service whose methods are tools. Only the `presenters/mcp/` folders import the decorator and the shared tool schemas from `@storywarden/core/mcp`; play's tool server imports only the registry.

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
| `CadenceTools`            | `libs/combat/`     | `combat.tools.ts`              | 15    |
| `ResolutionTools`         | `libs/checks/`     | `checks.tools.ts`              | 4     |

The two narrative classes are split by responsibility so each file stays under 400 lines.

### The Class

- A tool class is a service class, and "Constructors" applies: it receives only the services its tools use, typed as a `Pick` of an interface or class, plus its scope values (`sessionId`, `rulesPackId`, …) and function-typed scope inputs (`transaction`, `getEventMetadata`, `saveCheckpoint`). A tool class whose services take the campaign or session receives `session`, a function that returns the session's context with the turn current at the call, instead of the session id and `getEventMetadata` (the character tools). More than 3 dependencies take one `<Class>Deps` object, which the file exports for the tests.
- Each tool is one method with `@Tool({ name, description, input, output })`, plus `isAvailable` when the tool is gated. The class's tools register in the order its methods are declared, and that order is part of the registration order.
- The schemas are module-level constants (`updateSceneStateInput`, `updateSceneStateOutput`), because the method's types name them: its parameter is `z.output<typeof xInput>` and its result `Promise<z.output<typeof xOutput>>`, written out. A method may leave the parameter out when the tool reads no input.
- A method that does synchronous work wraps it in `promiseTry` (`libs/shared/src/util/promise-try.ts`), so a thrown error becomes a rejected promise. A tool that writes several rows runs them in one `transaction(…)`.
- A tool checks every character it names against characters' `CharacterScope` with the call's session (`characterScope.require(session, id)`, which throws `Character not found: <id>`), never against the repository and its own copy of the campaign coordinates.
- A method without `@Tool` is not a tool. Use `private` methods for helpers that read the deps, and module-level functions for helpers that do not.

From `libs/campaigns/src/presenters/mcp/scene.tools.ts`:

```ts
/** What the scene tools use: the session, its scene state and event log, and its checkpoints. */
export type SceneToolsDeps = {
  sessionId: string;
  sessions: Pick<SessionRepository, 'getSceneState' | 'setSceneState'>;
  eventLog: Pick<EventLogRepository, 'append'>;
  checkpoints: Pick<CheckpointService, 'load'>;
  /** Saves a checkpoint of the session; the use case `save_checkpoint` runs. */
  saveCheckpoint: (label: string) => Promise<string>;
};

/** The tools for the session's scene state and its checkpoints. */
export class SceneTools {
  constructor(private readonly deps: SceneToolsDeps) {}

  @Tool({
    name: 'update_scene_state',
    description: 'Persist updates to the current scene state.',
    input: updateSceneStateInput,
    output: updateSceneStateOutput
  })
  updateSceneState(
    patch: z.output<typeof updateSceneStateInput>
  ): Promise<z.output<typeof updateSceneStateOutput>> {
    return promiseTry(() => {
      const scene = coerceSceneState(patch, this.currentScene());

      this.deps.sessions.setSceneState(this.deps.sessionId, scene);
      this.deps.eventLog.append(this.deps.sessionId, 'scene_updated', scene);

      return { ok: true as const, scene };
    });
  }
  // …
}
```

### Shared Helpers

A helper that one class uses is a private method or a module-level function in that class's file. A helper that several areas of one library share sits in its own file next to that library's tool classes, named for what it does. The schemas that every area shares are in `@storywarden/core/mcp`. There is no `support/` folder.

| File                                                         | Holds                                                                                                                   | Used by                                               |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `libs/core/src/mcp/common.dto.ts`                            | the shared input and output schemas: non-empty strings, ids, runtime subjects, pack-scoped refs and character summaries | almost every area                                     |
| `libs/characters/src/presenters/mcp/runtime-subjects.ts`     | `characterSubject`, and the scope checks `assertScopedSubject` and `assertScopedCollectionOwner` over `CharacterScope`  | runtime state, effects, recovery, owned items, powers |
| `libs/characters/src/presenters/mcp/runtime-state-events.ts` | the `resource_state_changed` and `effect_state_changed` events                                                          | runtime state, effects, recovery                      |
| `libs/characters/src/presenters/mcp/character-projection.ts` | `refreshCharacterProjection`: refresh a character's projection and record the reconciliation it made                    | owned items, powers                                   |
| `libs/narrative/src/presenters/mcp/dto/narrative.dto.ts`     | the narrative row, ref and explanation schemas                                                                          | `NarrativeStateTools`, `NarrativeInfluenceTools`      |

A schema that another area reuses stays exported from the area that owns it: `recovery.tools.ts` imports `resourceMutationSchema` from `runtime-state.tools.ts` and `removeEffectResultSchema` from `effect.tools.ts`.

### The Decorator

- `@Tool` (`libs/core/src/mcp/tool.decorator.ts`) records the method on its class's prototype when the class is defined (see "Decorators"). `toolsOf(instance)` binds the recorded methods to the instance the first time it is called for it, and lists them in declaration order, a base class's methods first.
- A tool's `invoke` is `invokeTool` (`libs/core/src/mcp/tool-contract.ts`): it parses the input, calls the method, and validates the result against the output schema. The error texts match what the MCP SDK reports for the same failures, so in-process callers and MCP callers see the same errors.
- `Tool<I, O>(options)` returns a decorator generic in the class, and it accepts only a method of type `(input: z.output<I>) => Promise<z.output<O>>`. On any other method, and on a `static` method (whose decorator receives the class instead of its prototype, so no instance would list it), `tsc` reports TS1241 at the `@Tool` line. `libs/core/src/mcp/tool.decorator.spec.ts` pins this with `// @ts-expect-error` lines, which `npm run check` verifies.

### Availability

A gated tool passes `isAvailable`, a predicate over the instance, which the registry asks once, when it is built. The flag comes in through the constructor, from the tools module's scope (`ToolsScope.turnContextAvailable`). The predicate sits inside the class body, so it may read a private field. From `libs/narrative/src/presenters/mcp/narrative-influence.tools.ts`:

```ts
@Tool({
  name: 'record_narrative_influence',
  description: 'Record a narrative influence explanation linked to the current turn.',
  input: recordNarrativeInfluenceInput,
  output: narrativeInfluenceExplanationSchema,
  isAvailable: (tools: NarrativeInfluenceTools) => tools.deps.turnContextAvailable
})
```

### The Tools Module

- `ToolsModule` (`libs/play/src/application/tool-server/tools.module.ts`) is the tools' module at session scope. `SessionScope` builds it last, after every session-scope module, and every caller takes its registry: the live session (`sessionScope.tools.registry`) and the MCP server process (`createPersistentToolRegistry`).
- It receives `ToolsModuleDeps`: its scope (`ToolsScope`: the session id, the rules pack id, `turnContextAvailable`, the runner, `getEventMetadata`, `session`, `saveCheckpoint`), the `eventLog` and `rules` repositories and the characters providers (`characters`) of the application context, and every module a tool takes services from: `campaign`, `narrative` (app scope), `narrativeCampaign`, `resolutionCampaign` (campaign scope), and `narrativeSession`, `cadenceSession` (session scope).
- Deps that several classes share are built once, as constructor locals: `sessionEvents` (the session id, the runner, the event log and `getEventMetadata`), which the narrative state tools spread into their deps; `characterEvents` (`session`, the runner and the event log), which the character tools spread (encounter entity, runtime state, effect and recovery tools, and owned item and power tools through `ownedCollections`); the `characterScope`; and `ownedCollections`, which `OwnedItemTools` and `PowerTools` both take whole, with the one `refreshCharacterProjection` adapter arrow.
- The constructor then lists the tool classes in registration order and passes them to `createToolRegistry`. The registration order is the order `tools/list` returns, and `libs/play/src/application/tool-server/tools.module.spec.ts` pins it, with and without a turn context. The `tools/list` snapshot sorts the tools by name, so it pins only their contracts.
- `createToolRegistry(providers)` (`libs/core/src/mcp/tool-registry.ts`) takes tool-class instances only. It refuses an object without `@Tool` methods, checks that names are unique across all the tools, available or not, then keeps the tools that are available.

```ts
this.registry = createToolRegistry([
  new DiceTools(),
  new RulesTools({
    sessionId: scope.sessionId,
    rulesPackId: scope.rulesPackId,
    rules: deps.rules,
    eventLog
  }),
  // …
  new OwnedItemTools(ownedCollections),
  new PowerTools(ownedCollections),
  new EncounterEntityTools({
    ...characterEvents,
    entityInstantiation: characters.entityInstantiation
  }),
  new RuntimeStateTools({
    ...characterEvents,
    characterScope,
    resourceStateService: characters.resourceStateService,
    effectStateService: characters.effectStateService
  })
  // …
]);
```

### Testing A Tool Class

- `libs/<library>/src/presenters/mcp/<area>.tools.spec.ts` builds its class with only the deps that class takes, and runs the tools through `createToolRegistry([tools])`. It either fakes them, with `notStubbed(path)` for every method the test does not call and `createFakeEventLog()` (both in `libs/shared/src/testing/fakes.ts`), or takes them from a seed: `seedRuntimeState()` (`libs/characters/src/testing/seed-runtime-state.ts`) returns the real characters repositories and services over an in-memory database, with a campaign and a session, and `seedNarrativeState()` (`libs/narrative/src/testing/seed-narrative-state.ts`) the deps of both narrative classes. `libs/campaigns/src/presenters/mcp/scene.tools.spec.ts` is the plain fake case and `libs/characters/src/presenters/mcp/effect.tools.spec.ts` uses both.
- A test that needs to reach a private helper tests the layer that owns the behavior instead: the domain service, or the shared helper file (`libs/characters/src/presenters/mcp/runtime-subjects.spec.ts`, `libs/characters/src/presenters/mcp/runtime-state-events.spec.ts`).

### Adding A Tool

1. Add a method with `@Tool` to the class of its area, with module-level input and output schemas, at the place in the class where its tool should register. A new area is a new `<area>.tools.ts` file with its class in its library's `src/presenters/mcp/`, exported from the library's `index.ts`, and one line in the `ToolsModule` list at its place in the registration order.
2. If the tool needs a service its class does not take yet, add it to the class's deps type as a `Pick`, and pass it in `ToolsModule`.
3. Add the tool's name to the registration order in `libs/play/src/application/tool-server/tools.module.spec.ts` and its input and output fixture to `libs/play/src/testing/tool-fixtures/` (narrative outputs go to `libs/narrative/src/testing/narrative-tool-outputs.ts`), test it in its area's `<area>.tools.spec.ts`, and update the `tools/list` snapshot (see `docs/codex-runtime-notes.md`).

## Checking The Conventions

Every injected dependency is typed as an interface, a class, a `Pick` of one, a port, a data type or a function, never an inline object type or the return type of a factory. Outside specs and test support, these return nothing:

- `git grep -n "ReturnType<typeof create" -- apps libs ':!*.spec.ts' ':!*/testing/*' ':!apps/mcp-server-e2e'`
- `git grep -nE "type [A-Za-z]+(Like|Store|Source) = \{" -- apps libs ':!*.spec.ts' ':!*/testing/*' ':!apps/mcp-server-e2e' ':!libs/*/src/application/ports/*' ':!libs/core/src/ai/adapters/codex/codex-client.ts'`
