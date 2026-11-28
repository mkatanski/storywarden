# Classes And Domain Modules

The code in `apps/` and `libs/` takes the shape of a NestJS app (classes, constructor injection, one module per domain) without the NestJS framework. The audit domain (`libs/audit/`) is the pilot, and the snippets come from it unless marked as a target. SW-65 converts the other domains, SW-66 gives them their modules, SW-67 turns the tools into classes, and SW-70 turns the three scopes into classes in `libs/play/src/application/scopes/`.

We do not use NestJS itself yet; phase 2 of the move in `docs/architecture/nest-nx-target.md` brings it. The toolchain is ready for it: the app bundles and the tests compile legacy decorators with their metadata (see "Decorators"), and `@typescript-eslint/no-extraneous-class` allows the empty decorated classes that Nest modules are. Most wiring depends on run-time data, the system module a campaign is pinned to and the session id, which section 5 of that document maps onto Nest.

## Repositories, Ports, Services And Functions

**Repositories** are everything that runs SQL: the repositories, the event log, and the SQL-backed "services" (`SqliteRulesService`, `SqliteCheckpointService`). Each is a named interface plus a `Sqlite` class:

- The interface has the plain role name (`EventLog`, `RulesService`), is an `interface`, and declares methods with method syntax (`get(id: string): TurnRecord | null;`), so `unbound-method` also checks calls made through it.
- It sits at the top of the class's file, with a doc comment. `index.ts` exports it with `export type`.

**Ports** are interfaces too: a port that a consumer owns to break a cycle (see "Depending On Another Domain"), in its library's `src/application/ports/`, and the AI runtime port `AgentRuntime` (`libs/core/src/ai/agent-runtime.port.ts`).

**Services** are every other class with dependencies. A service is a plain class named by its role (`NarrativeStateService`, `ResolutionService`), with no interface and no prefix:

- Where a named type for the service exists (`EffectStateService`, `RecoveryStateService`, `ResourceStateService`, `CharacterStateProjectionService`, `EntityInstantiationService`, `OwnedRuntimeCollectionsService`, cadence's `CadenceProjector`), the class takes that name and the type goes away.
- `index.ts` exports it with `export type { NarrativeStateService }`. Code outside the library can name it but not construct it (TS1362); the domain module constructs it.

**Things built once from configuration** are a class when they hold state and behavior (`NarrativeKindCatalog`, `ResolutionLookup`, `CharacterSchemaValidator`, game-system's `ModuleDiagnosticsSink`), and a function when they are pure.

**Functions stay functions** when they hold no dependencies: `collectOwnerAuditEntries`, `buildTurnExplanationDossier`. These `create*` functions are not factories of a service and keep their names: `createCampaign` (a repository command), `createSeededRandom` (returns a random source), `createRulesPackFromModule` and `createModuleDiagnostic` (build data), `createDnd5eSrdV1DefaultLookup` (provider data, in `libs/plugins/dnd5e-srd-v1/src/`), and `createCharacterSchemaValidator`, which reads the schema file and then returns `new CharacterSchemaValidator(…)`, because a constructor does no I/O.

```ts
/** The append-only log of everything that happened in a session, with each entry's visibility. */
export interface EventLog {
  append(
    sessionId: string,
    kind: string,
    payload: unknown,
    visibility?: Visibility,
    metadata?: EventMetadata
  ): number;
  listRecent(sessionId: string, limit?: number): AuditEventEntry[];
  listOwnerAudit(sessionId: string): AuditEventEntry[];
}

export class SqliteEventLog implements EventLog {
  private readonly selectRecent: RowQuery<EventRow>;
  // …

  constructor(private readonly db: GameDb) {
    this.selectRecent = prepareRowQuery(db, { label: 'event log', row: eventRowSchema, sql: `…` });
    // …
  }

  listRecent(sessionId: string, limit = 20): AuditEventEntry[] {
    return this.selectRecent.all(sessionId, limit).map(toAuditEventEntry);
  }
  // …
}
```

## Constructors

- Up to 3 dependencies: positional `private readonly` parameter properties. A parameter used only inside the constructor is a plain parameter.
- More than 3, or two of the same type: one named deps object, `<Class>Deps`, passed as the one parameter and stored as `private readonly deps` or copied into fields. An existing input type is renamed to it. `RecoveryServiceDeps` has two `{ id: string }[]` fields, and `CadenceServiceDeps` has 11.
- Fields are assigned in the constructor body. A field initializer cannot read a parameter property: with `useDefineForClassFields` (our ES2023 target) it runs first, and `tsc` reports TS2729.
- A constructor may validate and build lookup maps (pure computation, no I/O), such as `assertRecoveryTargetsKnown` and `buildRecoveryDefinitionMap`.
- A class that needs I/O before it can be built gets a factory that does the I/O and then calls `new`: the function `createCharacterSchemaValidator` reads its schema file, and the static `AppScope.open` opens and migrates the database.
- Function-typed parameters are allowed for scope inputs (`getEventMetadata`, the `TransactionRunner`) and for values a module adapts in one expression (`listCharacterIds`). Every other dependency is an object.
- Helpers that do not use `this` are module-level functions (`toAuditEventEntry`), not methods.

From `libs/characters/src/application/state/recovery-state.service.ts`:

```ts
export class RecoveryStateService {
  private readonly recoveryDefinitions: Map<string, RecoveryDefinition>;

  constructor(private readonly deps: RecoveryServiceDeps) {
    assertRecoveryTargetsKnown(deps);
    this.recoveryDefinitions = buildRecoveryDefinitionMap(deps.recoveries);
  }
  // …
}
```

## File Names

- A file name carries its role as a NestJS suffix, `<name>.<role>.ts` in kebab-case (`combat.service.ts`, `sqlite-turn.repository.ts`, `combat.tools.ts`, `combat.types.ts`). The list of roles is closed (`docs/architecture/nest-nx-target.md`, section 3.1); a file with another role is named after its main class (`combatant-remover.ts` holds `CombatantRemover`). Class names keep the old layout's names until phase 2, so `combat.service.ts` holds `CadenceService`.
- A domain module lives at the root of its library's `src/`, in `<library>.module.ts` (`libs/audit/src/audit.module.ts`). Scope modules live in `<library>-campaign.module.ts` and `<library>-session.module.ts`; checks has only a campaign module, in `checks.module.ts`. The campaign studio module, which stands outside the scopes, lives in `libs/campaigns/src/campaign-studio.module.ts`. The scope classes live in `libs/play/src/application/scopes/<scope>.scope.ts`.
- Collaborators of a split class live in a folder named after the class's file (`sqlite-turn-repository/`), with files named by responsibility.

## Splitting A Large Class

- Split a class only when it would pass the 400-line limit; a small repository stays one class. Split it by responsibility into collaborator classes, not into one class plus free functions that take a `*Deps` object.
- Two levels at most: the class and its collaborators. A collaborator keeps its own prepared statements as fields and does not delegate further: it never constructs collaborators of its own. The main class may still hand one collaborator to another (`SqliteRulesService` hands its `CompendiumLookup` to `RelatedRecords` and `PlayBundleBuilder`), so a call may run three deep.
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
export class SqliteTurnRepository implements TurnRepository {
  private readonly queries: TurnQueries;
  private readonly commands: TurnCommands;

  constructor(private readonly db: GameDb) {
    this.queries = new TurnQueries(db);
    this.commands = new TurnCommands(db);
  }

  start(input: StartTurnInput): StartedTurn {
    return runInTransaction(this.db, () => this.commands.start(input));
  }

  get(id: string): TurnRecord | null {
    return this.queries.get(id);
  }
  // …
}
```

## Transactions

- Keep every transaction boundary exactly where it is. A collaborator may call `runInTransaction` itself. For example, the campaign repository runs a campaign insert and the seed of its policy version in one transaction, and the seed nests a policy sync as a savepoint; the converted class must do the same.
- A class that runs SQL wraps its work in `runInTransaction(this.db, () => …)` from `@storywarden/core/database`. A nested call becomes a savepoint. Never call `db.transaction(work)` directly: it only builds a wrapper, and a forgotten trailing `()` does nothing, silently.
- A class that runs no SQL never sees `GameDb`. If it needs a transaction across several repositories, it receives a `TransactionRunner` (`<T>(work: () => T) => T`, in `libs/core/src/database/database.ts`). The app scope builds one runner next to `GameDb` (`AppScope.transaction`), and the campaign and session scopes pass it to each module that needs it, as a constructor parameter next to its other scope inputs.
- In SW-65, `TransactionRunner` replaced `RecoveryTransactionRunner`, `CadenceServiceInput.transaction`, the characters service's `options.transaction` and the tool context's `ToolTransactionRunner`.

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

## Domain Modules

A domain module is our version of `@Module({ imports, providers, exports })`. It is a class:

- **Receives** (imports) in its constructor: its scope's inputs (`GameDb` at app scope), then the modules of the domains it may import, then one provider for each port it owns, typed as that port.
- **Builds** (providers) every class of its domain at its scope, with `new`, in the constructor. Nothing else constructs these classes, except tests.
- **Exports** public `readonly` fields, typed as interfaces for repositories and as classes for services. What it builds but does not export stays a constructor local or a private field.

The scope classes (`AppScope`, `CampaignScope`, `SessionScope`; see "Scopes") construct the domain modules; nothing else does, except tests.

What a module may contain besides `new`:

- One-expression adapter arrows, such as `listCharacterIds: () => scope.listSummaries().map((s) => s.id)`.
- A ternary for an optional provider: `system.advancementDerivedActorState ? new AdvancementDerivedStateService(…) : undefined`. No null-object classes.
- A `??` default for an optional input: `system.resolution?.profiles ?? []`, `scope.system.cadence?.definitions ?? emptyCadenceDefinitions()`, `scope.generateCharacterSuggestion ?? (() => Promise.resolve({}))`.
- A call to a pure loader or factory whose result goes straight to a constructor or into a local that a constructor receives: `loadCharacterCreationConfig(system.character.creationPath)`, `createCharacterSchemaValidator(system.character.schemaPath)`, `buildCampaignDir(scope.dataDir, scope.campaignId)`. The function does its own checks (a loader reads and parses its file, `buildCampaignDir` checks the id); the module only passes the result on.
- Nothing else. A branch, a loop, a `throw` or more than one expression is a rule, and so is any of the above that grows logic of its own; it goes into a named class owned by a domain or a use case.

Because a module has instance fields, `no-extraneous-class` accepts it; the rule only rejects classes that have nothing but a constructor, or only static members.

```ts
export class AuditModule {
  readonly eventLog: EventLog;
  readonly turns: TurnRepository;
  readonly explanations: ExplanationRepository;

  constructor(db: GameDb) {
    this.eventLog = new SqliteEventLog(db);
    this.turns = new SqliteTurnRepository(db);
    this.explanations = new SqliteExplanationRepository(db);
  }
}
```

A library's `src/index.ts` exports the module classes, the interfaces, ports and data types, the service classes with `export type`, pure functions and the tool classes; never a `Sqlite` class. Its `src/testing/index.ts`, the `@storywarden/<library>/testing` entry point, exports the `Sqlite` classes and anything else that only specs in other projects need: a spec elsewhere constructs `SqliteEventLog` from `@storywarden/audit/testing`, and a spec inside the library imports the class's file.

| Module                     | Scope    | Receives                                                                                                                                                                                   | Exports                                                                                                                                                                                                                                                                                                          |
| -------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AuditModule`              | app      | `GameDb`                                                                                                                                                                                   | `eventLog`, `turns`, `explanations`                                                                                                                                                                                                                                                                              |
| `RulesModule`              | app      | `GameDb`                                                                                                                                                                                   | `rules`                                                                                                                                                                                                                                                                                                          |
| `ActorsModule`             | app      | `GameDb`                                                                                                                                                                                   | `characters`, `characterDerivedState`, `encounterEntities`, `ownedItems`, `preparedPowers`, `runtimeSubjectResources`, `runtimeSubjectEffects`                                                                                                                                                                   |
| `CadenceModule`            | app      | `GameDb`                                                                                                                                                                                   | `progression`, `cadenceState`, `combatantRemover`                                                                                                                                                                                                                                                                |
| `CampaignModule`           | app      | `GameDb`                                                                                                                                                                                   | `campaigns`, `canon`, `sessions`, `policyVersions`, `checkpoints`                                                                                                                                                                                                                                                |
| `NarrativeModule`          | app      | `GameDb`                                                                                                                                                                                   | `narrativeRefs`, `pendingNarrativeInfluences`, `relationships`, `narrativeConsequences`, `narrativeThreads`                                                                                                                                                                                                      |
| `ActorsCampaignModule`     | campaign | the campaign, the module (as the `ActorsSystem` port), the rules pack id, the data directory, the runner, the caller's lookups; `ActorsModule`, `RulesModule`; the `CombatantRemoval` port | `characterScope`, `advancementDerivedStateService` (when the module has the capability), `projectionService`, `resourceStateService`, `effectStateService`, `recoveryService`, `characterEffectExpiry`, `ownedRuntimeCollections`, `entityInstantiation`, `subjectSheets`, `characterService`, `creationService` |
| `NarrativeCampaignModule`  | campaign | the campaign id, the module (as `NarrativeSystem`); `NarrativeModule`, `ActorsModule`, `CampaignModule`                                                                                    | `narrativeStateService`, `narrativeContextService`                                                                                                                                                                                                                                                               |
| `ResolutionCampaignModule` | campaign | the module (as `ResolutionSystem`); `ActorsCampaignModule`                                                                                                                                 | `resolutionService`                                                                                                                                                                                                                                                                                              |
| `ActorsSessionModule`      | session  | the session id, `getEventMetadata`; `ActorsModule`, `AuditModule`                                                                                                                          | `reconciliationRecorder`                                                                                                                                                                                                                                                                                         |
| `NarrativeSessionModule`   | session  | the session id, the runner; `NarrativeModule`, `AuditModule`                                                                                                                               | `narrativeInfluenceService`                                                                                                                                                                                                                                                                                      |
| `CadenceSessionModule`     | session  | the session id, `getEventMetadata`, the runner, the module (as `CadenceSystem`); `CadenceModule`, `AuditModule`, `ActorsCampaignModule`                                                    | `cadenceService`                                                                                                                                                                                                                                                                                                 |
| `CampaignSessionModule`    | session  | the session id, the campaign id, the data directory; `CampaignModule`, `AuditModule`                                                                                                       | `policyService`                                                                                                                                                                                                                                                                                                  |
| `CampaignStudioModule`     | campaign | the campaign id, the draft generator, whether drafts go to canon; `CampaignModule`                                                                                                         | `studioService`                                                                                                                                                                                                                                                                                                  |

A module with more than three constructor parameters takes one deps object, as any class does: `{ scope, actors, rules, combatantRemoval }`. Each campaign and session module types the loaded system module as a port of its own domain (`ActorsSystem`, `NarrativeSystem`, `ResolutionSystem`, `CadenceSystem`), because game-systems imports those libraries; `CampaignScope` and `SessionScope` pass the `LoadedSystemModule`, which matches each by shape.

## Scopes

| Scope    | Built once per                                 | Inputs                                                | Holds                                                                                                                           | Built by                                                                                         |
| -------- | ---------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| app      | database connection; the TUI process opens one | `GameDb`, the `TransactionRunner`, the data directory | every repository, the event log, checkpoints, the rules index                                                                   | `AppScope.open`; the AI runtime in `openStorywarden`                                             |
| campaign | campaign and pinned system module              | the campaign record, `LoadedSystemModule`, the runner | everything that reads module definitions or is bound to one campaign: character scope, actor state, narrative state, resolution | `new CampaignScope(appScope, input)`                                                             |
| session  | session                                        | the session id, `getEventMetadata`                    | cadence, the campaign policy, the narrative influences, the reconciliation recorder, the tools (`ToolsModule`)                  | `new SessionScope(campaignScope, input)`, also for the MCP server process through `tool-server/` |

- A class lives in the earliest scope whose inputs cover its constructor. If it needs the session id, session; if it needs the system module or a campaign id, campaign; otherwise app.
- Repositories are always app scope. They take campaign and session ids as method arguments.
- A domain has one module per scope it has classes in: `AuditModule` (app), `NarrativeCampaignModule` (campaign), `CadenceSessionModule` (session). A scope module receives its domain's module from the scope before.
- Each scope is a class in `libs/play/src/application/scopes/`, our version of one root module per scope: `AppScope` (`app.scope.ts`), `CampaignScope` (`campaign.scope.ts`) and `SessionScope` (`session.scope.ts`). The use cases open a campaign or session scope at run time, when a player picks a campaign or starts a session, so building one is application work and the scopes live with the use cases. There is no composition layer.
- A scope only builds the modules of its scope, in its constructor, in dependency (topological) order: every module after the modules it receives. Its public `readonly` fields are its inputs and its modules, and it receives the scope before it as its first constructor parameter, which it keeps as a field (`campaignScope.appScope`, `sessionScope.campaignScope`). From `CampaignScope`:

```ts
constructor(appScope: AppScope, input: CampaignScopeInput) {
  const { campaign, system } = input;

  this.appScope = appScope;
  // …
  this.rulesPack = createRulesPackFromModule(system);
  this.actors = new ActorsCampaignModule({
    scope: { campaign, system, rulesPackId: this.rulesPack.id, dataDir: appScope.dataDir, … },
    actors: appScope.actors,
    rules: appScope.rules,
    combatantRemoval: appScope.cadence.combatantRemover
  });
  this.narrative = new NarrativeCampaignModule({ scope: { campaignId: campaign.id, system }, … });
  this.resolution = new ResolutionCampaignModule(system, this.actors);
}
```

- Constructors do no I/O (see "Constructors"). Opening and migrating the database is the static factory `AppScope.open(dataFile)`, which then calls `new AppScope(db, dataFile)`; when a migration throws, it closes the database before it rethrows. The constructor only builds the app-scope modules on the open database. `CampaignScope` and `SessionScope` have no factory: they are built with `new`, and their construction writes nothing and indexes nothing.
- `AppScope` owns the connection: its `close()` closes it, and closing it again does nothing. `transaction` is a `TransactionRunner` field, not a method, because the scopes hand it on as a scope input.
- One process opens one app scope. The facade (`openStorywarden`) opens it, every onboarding handle, session handle and studio it opens shares it, and its `dispose()` closes it; if building the facade's agent runtime throws, `openStorywarden` closes it before it rethrows. `createLiveSession`, for a caller without a facade, opens an app scope of its own and closes it with `close()`. The MCP server process and each module example open their own.
- The campaign studio is the one module outside the three scopes: `CampaignStudioModule` needs a campaign id and a draft generator but not the pinned system module, so the method `AppScope.createCampaignStudio(scope)` builds it on the app scope.
- The built-in advancement provider registry (`builtInAdvancementProviders`) lives in `libs/game-systems/src/infrastructure/built-in-advancement-providers.ts`: game-systems is the one library that imports a plugin, and the use-case entry points pass the registry down.
- The scopes hold no use case, and from play they import only each other and `ToolsModule`. Session startup (`runSessionStartup`) and checkpoint saving (`saveSessionCheckpoint`) live in `libs/play/src/application/live-session/`. The session scope receives checkpoint saving as a scope input (`saveCheckpoint`) and hands it to the `ToolsModule`, which gives it to `SceneTools` for the `save_checkpoint` tool.

## Depending On Another Domain

- **The provider exports the interface (the default).** If the consumer may import the provider (the edge is in the library constraints of `docs/architecture/nest-nx-target.md`, section 1.4, or the consumer is play), it depends on the provider's interface or service class. If the edge is missing and adding it keeps the graph acyclic, the edge is added. One contract has one name.
- **The consumer owns a port, only against a cycle.** If the provider already depends on the consumer, directly or through other domains, the consumer defines an `interface` in its library's `src/application/ports/`, named for its need, with only the methods or fields it reads. The provider's class says `implements` when its domain may import the consumer's, and otherwise matches by shape. System-specific code (the advancement providers in `libs/plugins/`) only ever implements ports.
- A repository writes only its own domain's tables. It may read other domains' tables in SQL, for joins and reference checks, without an edge: `TurnCommands` reads `sessions` and `campaigns`.

What the rule changed in SW-65:

| Before                                                                                                                                                                     | After                                                                                  | Edge                      |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------- |
| cadence `EventLogLike`                                                                                                                                                     | `Pick<EventLog, 'append'>`                                                             | new: cadence → audit      |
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

- The domain whose state a rule changes owns the rule, as a class with its own tests. Removing an encounter entity also removes its combatants. The combatants are cadence state, so cadence owns the class `CombatantRemover`. Actors removes the entity and may not import cadence, so actors owns the port `CombatantRemoval`, and its entity service calls it. `CombatantRemover` implements the port, and `CampaignScope` passes it to the actors module.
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
- Where a function is required, wrap the call in an arrow at the call site: `list: () => characterScope.listSummaries()`. Function-typed scope inputs and dispatch tables of arrows that call methods are fine.
- No arrow-function fields as methods, and no `.bind`. One kind of member keeps classes uniform, and only real methods can take method decorators.

## Test Fakes

- A consumer whose dependency a test fakes types it as `Pick<ServiceClass, 'a' | 'b'>`, or `Pick<Interface, …>` for a repository. An object-literal fake does not fit a class type with private members (TS2739: it lacks the private fields), and `Pick` keeps only public members.
- A fake is an object literal annotated with that type:

```ts
const eventLog: Pick<EventLog, 'append'> = {
  append() {
    // …
  }
};
```

- No `as` casts to make a fake fit, and no subclasses of the real classes. A test of a class constructs it directly: `new SqliteEventLog(db)`.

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

- A tool class is a service class, and "Constructors" applies: it receives only the services its tools use, typed as a `Pick` of an interface or class, plus its scope values (`sessionId`, `campaignId`, `rulesPackId`, …) and function-typed scope inputs (`transaction`, `getEventMetadata`, `saveCheckpoint`). More than 3 dependencies take one `<Class>Deps` object, which the file exports for the tests.
- Each tool is one method with `@Tool({ name, description, input, output })`, plus `isAvailable` when the tool is gated. The class's tools register in the order its methods are declared, and that order is part of the registration order.
- The schemas are module-level constants (`updateSceneStateInput`, `updateSceneStateOutput`), because the method's types name them: its parameter is `z.output<typeof xInput>` and its result `Promise<z.output<typeof xOutput>>`, written out. A method may leave the parameter out when the tool reads no input.
- A method that does synchronous work wraps it in `promiseTry` (`libs/shared/src/util/promise-try.ts`), so a thrown error becomes a rejected promise. A tool that writes several rows runs them in one `transaction(…)`.
- A tool checks every character it names against the campaign's `CharacterScope` from actors (`characterScope.require(id)`, which throws `Character not found: <id>`), never against the repository and its own copy of the campaign coordinates.
- A method without `@Tool` is not a tool. Use `private` methods for helpers that read the deps, and module-level functions for helpers that do not.

From `libs/campaigns/src/presenters/mcp/scene.tools.ts`:

```ts
/** What the scene tools use: the session, its scene state and event log, and its checkpoints. */
export type SceneToolsDeps = {
  sessionId: string;
  sessions: Pick<SessionRepository, 'getSceneState' | 'setSceneState'>;
  eventLog: Pick<EventLog, 'append'>;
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
- It receives `ToolsModuleDeps`: its scope (`ToolsScope`: the campaign and session ids, the rules pack id, `turnContextAvailable`, the runner, `getEventMetadata`, `saveCheckpoint`) and every module a tool takes services from: `audit`, `rules`, `actors`, `campaign`, `narrative` (app scope), `actorsCampaign`, `narrativeCampaign`, `resolutionCampaign` (campaign scope), and `actorsSession`, `narrativeSession`, `cadenceSession` (session scope).
- Deps that several classes share are built once, as constructor locals: `sessionEvents` (the session id, the runner, the event log and `getEventMetadata`), which the classes that change actor or narrative state spread into their deps (encounter entity, runtime state, effect, recovery and narrative state tools, and owned item and power tools through `ownedCollections`); the campaign's `characterScope`; and `ownedCollections`, which `OwnedItemTools` and `PowerTools` both take whole, with the one `refreshCharacterProjection` adapter arrow.
- The constructor then lists the tool classes in registration order and passes them to `createToolRegistry`. The registration order is the order `tools/list` returns, and `libs/play/src/application/tool-server/tools.module.spec.ts` pins it, with and without a turn context. The `tools/list` snapshot sorts the tools by name, so it pins only their contracts.
- `createToolRegistry(providers)` (`libs/core/src/mcp/tool-registry.ts`) takes tool-class instances only. It refuses an object without `@Tool` methods, checks that names are unique across all the tools, available or not, then keeps the tools that are available.

```ts
this.registry = createToolRegistry([
  new DiceTools(),
  new RulesTools({
    sessionId: scope.sessionId,
    rulesPackId: scope.rulesPackId,
    rules: deps.rules.rules,
    eventLog: audit.eventLog
  }),
  // …
  new OwnedItemTools(ownedCollections),
  new PowerTools(ownedCollections),
  new EncounterEntityTools({
    ...sessionEvents,
    entityInstantiation: actorsCampaign.entityInstantiation
  }),
  new RuntimeStateTools({
    ...sessionEvents,
    characterScope,
    resourceStateService: actorsCampaign.resourceStateService,
    effectStateService: actorsCampaign.effectStateService
  })
  // …
]);
```

### Testing A Tool Class

- `libs/<library>/src/presenters/mcp/<area>.tools.spec.ts` builds its class with only the deps that class takes, and runs the tools through `createToolRegistry([tools])`. It either fakes them, with `notStubbed(path)` for every method the test does not call and `createFakeEventLog()` (both in `libs/shared/src/testing/fakes.ts`), or takes them from a seed: `seedRuntimeState()` (`libs/characters/src/testing/seed-runtime-state.ts`) returns the real actor repositories and services over an in-memory database, and `seedNarrativeState()` (`libs/narrative/src/testing/seed-narrative-state.ts`) the deps of both narrative classes. `libs/campaigns/src/presenters/mcp/scene.tools.spec.ts` is the plain fake case and `libs/characters/src/presenters/mcp/effect.tools.spec.ts` uses both.
- A test that needs to reach a private helper tests the layer that owns the behavior instead: the domain service, or the shared helper file (`libs/characters/src/presenters/mcp/runtime-subjects.spec.ts`, `libs/characters/src/presenters/mcp/runtime-state-events.spec.ts`).

### Adding A Tool

1. Add a method with `@Tool` to the class of its area, with module-level input and output schemas, at the place in the class where its tool should register. A new area is a new `<area>.tools.ts` file with its class in its library's `src/presenters/mcp/`, exported from the library's `index.ts`, and one line in the `ToolsModule` list at its place in the registration order.
2. If the tool needs a service its class does not take yet, add it to the class's deps type as a `Pick`, and pass it in `ToolsModule`.
3. Add the tool's name to the registration order in `libs/play/src/application/tool-server/tools.module.spec.ts` and its input and output fixture to `libs/play/src/testing/tool-fixtures/` (narrative outputs go to `libs/narrative/src/testing/narrative-tool-outputs.ts`), test it in its area's `<area>.tools.spec.ts`, and update the `tools/list` snapshot (see `docs/codex-runtime-notes.md`).

## Migrating A Domain (SW-65)

SW-65 converted the domains in these steps. It is done: no migration wrapper is left.

1. **Edges first.** One serial step adds the three new edges to `DOMAIN_ALLOWLIST` and to the table in `invariants.md`, before any domain is converted.
2. **Waves.** A domain is converted after the domains whose new interfaces it types against. Wave 1, in parallel: rules, actors, resolution, cadence, campaign, game-system. Wave 2: narrative, which needs actors' `CharacterRepository` and campaign's `CampaignRepository`. Within a wave, type only against names that exist on the base branch; actors' existing service types keep their names when they become classes, so cadence can use them in wave 1.
3. **Per domain.** Convert each factory to a class (and an interface for a repository). Keep the factory as a one-line migration wrapper around `new X(…)` until the final step. Replace the domain's `ReturnType<typeof create…>` and `*Like`, `*Store` and `*Source` types as above, and its `*Deps` plus free functions with collaborator classes. Export the new names from `index.ts`.
4. **Hands off.** A converting agent does not edit the tools, the composition root (now the scope classes in `libs/play/src/application/scopes/`), `eslint/boundaries.mjs` or `docs/architecture/invariants.md`. The wrappers kept them compiling.
5. **Final serial step.** It removes the wrappers: each `createX(…)` in the composition root, the use cases and the tests becomes `new X(…)`, and `index.ts` exports the classes those construct as values until SW-66's modules take that over. It also replaces the `ReturnType<typeof create…>` uses outside the domain folders (the composition root, the tool context, the use cases, and the two in the authoring examples that name actors' schema validator), the `*Like` types in the tool context (removed in SW-67), `ToolTransactionRunner`, and campaign's `CharacterSummarySource`, whose replacement changes what composition passes.

Function-typed dependencies that composition filled with a rule (`removeCombatantsForSubject`, `resolveBlueprint`, `seedSubjectState`, `clearResources` and `clearEffects`, resolution's `getSubject`, `listGrantedPowerRefs`, the item and power validators) stayed until SW-66 turned them into ports and classes (see "Rules That Span Two Domains"). Done means these return nothing outside specs and test support, and every injected dependency is typed as an interface, a class, a `Pick` of one, a port, a data type or a function, never an inline object type:

- `git grep -n "ReturnType<typeof create" -- apps libs ':!*.spec.ts' ':!*/testing/*' ':!apps/mcp-server-e2e'`
- `git grep -nE "type [A-Za-z]+(Like|Store|Source) = \{" -- apps libs ':!*.spec.ts' ':!*/testing/*' ':!apps/mcp-server-e2e' ':!libs/*/src/application/ports/*' ':!libs/core/src/ai/adapters/codex/codex-client.ts'`
- `git grep -n "Migration wrapper" -- apps libs`
