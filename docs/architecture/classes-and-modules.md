# Classes And Domain Modules

`src/` takes the shape of a NestJS app (classes, constructor injection, one module per domain) without the NestJS framework. The audit domain (`src/domains/audit/`) is the pilot, and the snippets come from it unless marked as a target. SW-65 converts the other domains, SW-66 gives them their modules, and SW-67 turns the tools into classes.

We do not use NestJS itself, because:

- tsx, vitest and esbuild cannot emit `emitDecoratorMetadata`, so injection by type would need SWC for the apps (`src/apps/tui`, `mcp-server`, `module-check`) and the tests.
- Most wiring depends on run-time data: the system module a campaign is pinned to, and the session id. NestJS would not wire that part either.
- NestJS modules are empty decorated classes, which `@typescript-eslint/no-extraneous-class` rejects.

## Repositories, Ports, Services And Functions

**Repositories** are everything that runs SQL: the repositories, the event log, and the SQL-backed "services" (`SqliteRulesService`, `SqliteCheckpointService`). Each is a named interface plus a `Sqlite` class:

- The interface has the plain role name (`EventLog`, `RulesService`), is an `interface`, and declares methods with method syntax (`get(id: string): TurnRecord | null;`), so `unbound-method` also checks calls made through it.
- It sits at the top of the class's file, with a doc comment. `index.ts` exports it with `export type`.

**Ports** are interfaces too: a port that a consumer owns to break a cycle (see "Depending On Another Domain"), in `<domain>/ports.ts`, and the AI runtime port `AgentRuntime` (`src/infra/ai/runtime.ts`).

**Services** are every other class with dependencies. A service is a plain class named by its role (`NarrativeStateService`, `ResolutionService`), with no interface and no prefix:

- Where a named type for the service exists (`EffectStateService`, `RecoveryStateService`, `ResourceStateService`, `CharacterStateProjectionService`, `EntityInstantiationService`, `OwnedRuntimeCollectionsService`, cadence's `CadenceProjector`), the class takes that name and the type goes away.
- `index.ts` exports it with `export type { NarrativeStateService }`. Code outside the domain can name it but not construct it (TS1362); the domain module constructs it.

**Things built once from configuration** are a class when they hold state and behavior (`NarrativeKindCatalog`, `ResolutionLookup`, `CharacterSchemaValidator`, game-system's `ModuleDiagnosticsSink`), and a function when they are pure.

**Functions stay functions** when they hold no dependencies: `collectOwnerAuditEntries`, `buildTurnExplanationDossier`. These `create*` functions are not factories of a service and keep their names: `createCampaign` (a repository command), `createSeededRandom` (returns a random source), `createRulesPackFromModule` and `createModuleDiagnostic` (build data), `createDnd5eSrdV1DefaultLookup` (provider data, in `src/plugins/dnd5e-srd-v1/`), and `createCharacterSchemaValidator`, which reads the schema file and then returns `new CharacterSchemaValidator(…)`, because a constructor does no I/O.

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
- Function-typed parameters are allowed for scope inputs (`getEventMetadata`, the `TransactionRunner`) and for values a module adapts in one expression (`listCharacterIds`). Every other dependency is an object.
- Helpers that do not use `this` are module-level functions (`toAuditEventEntry`), not methods.

From `src/domains/actors/state/recovery-service.ts`:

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

- No NestJS suffixes (`.service.ts`, `.repository.ts`, `.module.ts`). Files are kebab-case. A new file is named after its main class or interface. Existing files keep their names during SW-65, so `recovery-service.ts` holds `RecoveryStateService`.
- A domain module lives in `<domain>-module.ts` (`audit-module.ts`). Scope modules live in `<domain>-campaign-module.ts` and `<domain>-session-module.ts`. The campaign studio module, which stands outside the scope objects, lives in `campaign-studio-module.ts`.
- Collaborators of a split class live in a folder named after the class's file (`turn-repository/`), with files named by responsibility.

## Splitting A Large Class

- Split a class only when it would pass the 400-line limit; a small repository stays one class. Split it by responsibility into collaborator classes, not into one class plus free functions that take a `*Deps` object.
- Two levels at most: the class and its collaborators. A collaborator keeps its own prepared statements as fields and does not delegate further: it never constructs collaborators of its own. The main class may still hand one collaborator to another (`SqliteRulesService` hands its `CompendiumLookup` to `RelatedRecords` and `PlayBundleBuilder`), so a call may run three deep.
- The main class builds its private collaborators itself and may hand one to another (`NarrativeKindCatalog` to the narrative concerns). Private collaborators need no interface. A collaborator that two classes of the module share, or that a test must replace, is built by the module and injected.
- Never spread a class instance: its methods live on the prototype, so the spread drops them. Spread only plain objects, such as dispatch tables of arrows.

| Class                          | Folder                      | Collaborators                                                                                                                                                                               |
| ------------------------------ | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SqliteTurnRepository`         | `turn-repository/`          | `TurnQueries`, `TurnCommands`                                                                                                                                                               |
| `SqliteCadenceStateRepository` | `cadence-state-repository/` | one per table: `SessionStateTable`, `ElapsedStateTable`, `CounterStateTable`, `EncounterStateTable`, `CombatantStateTable`, `CombatantSlotStateTable`, `TravelStateTable`, `RestStateTable` |
| `NarrativeStateService`        | `service/`                  | one per concern: `NarrativeRefs`, `RelationshipStates`, `NarrativeConsequences`, `NarrativeThreads`, `NarrativeLifecycle`, `NarrativeStateRecords`, plus `NarrativeKindCatalog`             |
| `CadenceService`               | `service/command-handlers/` | `CombatCommands`, `TimeAndTravelCommands`, `RestCommands`                                                                                                                                   |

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

- Keep every transaction boundary exactly where it is. A collaborator may call `runInTransaction` itself. For example, the campaign repository inserts a campaign outside the seed transaction, and the seed nests a policy sync as a savepoint; the converted class must do the same.
- A class that runs SQL wraps its work in `runInTransaction(this.db, () => …)` from `#infra/db/database.js`. A nested call becomes a savepoint. Never call `db.transaction(work)` directly: it only builds a wrapper, and a forgotten trailing `()` does nothing, silently.
- A class that runs no SQL never sees `GameDb`. If it needs a transaction across several repositories, it receives a `TransactionRunner` (`<T>(work: () => T) => T`, in `src/infra/db/database.ts`). The app scope builds one runner next to `GameDb` (`storage.transaction` today), and the composition root passes it to each campaign-scope module that needs it, as a constructor parameter next to its other scope inputs.
- In SW-65, `TransactionRunner` replaced `RecoveryTransactionRunner`, `CadenceServiceInput.transaction`, the characters service's `options.transaction` and the tool context's `ToolTransactionRunner`.

## Decorators

- Standard (TC39) decorators only. `experimentalDecorators` stays off. No `emitDecoratorMetadata`, no parameter decorators, no `reflect-metadata`. esbuild (in tsx and vitest) compiles standard decorators with the current `tsconfig.json`.
- A decorator that must find the methods it decorates collects them per instance with `context.addInitializer`. It never reads `context.metadata`: Node 26 has no `Symbol.metadata`, so esbuild stores the metadata under `Symbol.for('Symbol.metadata')`, while `tsc`'s own emit would give `undefined`.
- The one planned decorator is `@Tool` (SW-67). A spike collected decorated methods this way under tsx and vitest, and `tsc` checked the decorator's types. In sketch:

```ts
context.addInitializer(function (this: This) {
  register(this, definition, (input: Input) => method.call(this, input));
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

`index.ts` exports the module classes, the interfaces, ports and data types, the service classes with `export type`, and pure functions; never a `Sqlite` class. Tests construct a class through its file path (`#domains/audit/event-log.js`), which the test import rules allow.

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
| `CadenceSessionModule`     | session  | the session id, `getEventMetadata`, the runner, the module (as `CadenceSystem`); `CadenceModule`, `AuditModule`, `ActorsCampaignModule`                                                    | `cadenceService`                                                                                                                                                                                                                                                                                                 |
| `CampaignSessionModule`    | session  | the session id, the campaign id, the data directory; `CampaignModule`, `AuditModule`                                                                                                       | `policyService`                                                                                                                                                                                                                                                                                                  |
| `CampaignStudioModule`     | campaign | the campaign id, the draft generator, whether drafts go to canon; `CampaignModule`                                                                                                         | `studioService`                                                                                                                                                                                                                                                                                                  |

A module with more than three constructor parameters takes one deps object, as any class does: `{ scope, actors, rules, combatantRemoval }`. Each campaign and session module types the loaded system module as a port of its own domain (`ActorsSystem`, `NarrativeSystem`, `ResolutionSystem`, `CadenceSystem`), because game-system imports those domains; the composition root passes the `LoadedSystemModule`, which matches each by shape.

## Scopes

| Scope    | Built once per                                 | Inputs                                                | Holds                                                                                                                           | Built by                                                                                     |
| -------- | ---------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| app      | database connection; the TUI process opens one | `GameDb`, the `TransactionRunner`, the data directory | every repository, the event log, checkpoints, the rules index, the AI runtime                                                   | `openStorage`; the AI runtime in `openStorywarden`                                           |
| campaign | campaign and pinned system module              | the campaign record, `LoadedSystemModule`, the runner | everything that reads module definitions or is bound to one campaign: character scope, actor state, narrative state, resolution | `createCampaignRuntime`                                                                      |
| session  | session                                        | the session id, `getEventMetadata`                    | cadence, the campaign policy, the tool context                                                                                  | `createSessionRuntime`, also for the MCP server process through `src/use-cases/tool-server/` |

- A class lives in the earliest scope whose inputs cover its constructor. If it needs the session id, session; if it needs the system module or a campaign id, campaign; otherwise app.
- Repositories are always app scope. They take campaign and session ids as method arguments.
- A domain has one module per scope it has classes in: `AuditModule` (app), `NarrativeCampaignModule` (campaign), `CadenceSessionModule` (session). A scope module receives its domain's module from the scope before.
- The composition root only builds the modules of each scope, in dependency (topological) order: every module after the modules it receives. `DOMAIN_ALLOWLIST` is alphabetical, not an order. Each scope is a plain object of its inputs and modules: `Storage` (`openStorage`), `CampaignRuntime` (`createCampaignRuntime`) and `SessionRuntime` (`createSessionRuntime`), in `src/composition/`. From `createCampaignRuntime`:

```ts
const rulesPack = createRulesPackFromModule(system);
const actors = new ActorsCampaignModule({
  scope: { campaign, system, rulesPackId: rulesPack.id, dataDir: storage.dataDir, … },
  actors: storage.actors,
  rules: storage.rules,
  combatantRemoval: storage.cadence.combatantRemover
});
const narrative = new NarrativeCampaignModule({ scope: { campaignId: campaign.id, system }, … });

return { storage, campaign, system, …, rulesPack, actors, narrative, resolution: new ResolutionCampaignModule(system, actors) };
```

- One process opens one app scope. The facade (`openStorywarden`) opens it, every onboarding handle, session handle and studio it opens shares it, and its `dispose()` closes it. `createLiveSession`, for a caller without a facade, opens storage of its own and closes it with `close()`. The MCP server process and each module example open their own.
- The campaign studio is the one module outside the three scope objects: `CampaignStudioModule` needs a campaign id and a draft generator but not the pinned system module, so `createCampaignStudio` builds it on the app scope.
- Composition holds no use case. Session startup (`runSessionStartup`) and checkpoint saving (`saveSessionCheckpoint`) live in `src/use-cases/live-session/`. The session scope still builds the `ToolContext` until SW-67, so it receives checkpoint saving as a scope input (`saveCheckpoint`) and hands it to the `save_checkpoint` tool.

## Depending On Another Domain

- **The provider exports the interface (the default).** If the consumer may import the provider (the edge is in `DOMAIN_ALLOWLIST`, or the consumer is `tools/`, `use-cases/` or `composition/`), it depends on the provider's interface or service class. If the edge is missing and adding it keeps the domain graph acyclic, the edge is added. One contract has one name.
- **The consumer owns a port, only against a cycle.** If the provider already depends on the consumer, directly or through other domains, the consumer defines an `interface` in `<consumer>/ports.ts`, named for its need, with only the methods or fields it reads. The provider's class says `implements` when its domain may import the consumer's, and otherwise matches by shape. System-specific code (the advancement providers in `src/plugins/`) only ever implements ports.
- A repository writes only its own domain's tables. It may read other domains' tables in SQL, for joins and reference checks, without an edge: `TurnCommands` reads `sessions` and `campaigns`.

What the rule changed in SW-65:

| Before                                                                                                                                                                         | After                                                                              | Edge                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- | ------------------------- |
| cadence `EventLogLike`                                                                                                                                                         | `Pick<EventLog, 'append'>`                                                         | new: cadence → audit      |
| narrative `createNarrativeRefResolver`'s inline `characters` type                                                                                                              | `Pick<CharacterRepository, 'get'>`                                                 | new: narrative → actors   |
| narrative `createNarrativeRefResolver`'s inline `campaigns` type                                                                                                               | `Pick<CampaignRepository, 'get'>`                                                  | new: narrative → campaign |
| cadence `EffectServiceLike`, `RecoveryServiceLike`                                                                                                                             | `Pick<EffectStateService, …>`, `Pick<RecoveryStateService, …>`                     | exists: cadence → actors  |
| campaign `CharacterSummarySource`                                                                                                                                              | `Pick<CharacterRepository, 'listSummaries'>`; composition passes the scoped list   | exists: campaign → actors |
| actors and narrative `*RepoLike`, `*ServiceLike`, `*Store` types, the resolver's inline `narrativeRefs`                                                                        | `Pick` of their own domain's interfaces and classes                                | none                      |
| rules `RulesPackSource`, actors `AdvancementDerivedStateSystemLike`; later the advancement provider contract that `src/plugins/` implements, and the combatant removal (SW-66) | ports in `ports.ts` (game-system imports rules and actors; cadence imports actors) | none, a cycle             |

The new edges are cadence → audit, narrative → actors and narrative → campaign. The graph stays acyclic.

SW-66 added no edge. Its ports are actors' `CombatantRemoval`, `OwnedRuntimeCollectionsLookup` and `ActorsSystem`, the advancement provider contract (moved from `actors/advancement/types.ts` to `actors/ports.ts`), and cadence's `CadenceSystem`, narrative's `NarrativeSystem` and resolution's `ResolutionSystem`.

## Rules That Span Two Domains

- The domain whose state a rule changes owns the rule, as a class with its own tests. Removing an encounter entity also removes its combatants. The combatants are cadence state, so cadence owns the class `CombatantRemover`. Actors removes the entity and may not import cadence, so actors owns the port `CombatantRemoval`, and its entity service calls it. `CombatantRemover` implements the port, and the composition root passes it to the actors module.
- A rule that only calls two domains in sequence and owns no state belongs to the use case that runs it.
- A rule never sits in the composition root. SW-66 gave each anonymous function that composition filled a function-typed dependency with an owner and tests:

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

## Methods Passed As Callbacks

`@typescript-eslint/unbound-method` reports a method passed around without its object: class methods, interface methods and object-literal methods alike.

- Pass the object, typed as its interface or a `Pick` of its class, rather than one of its methods.
- Where a function is required, wrap the call in an arrow at the call site: `listScopedCharacterSummaries: () => characterScope.listSummaries()`. Function-typed scope inputs and dispatch tables of arrows that call methods are fine.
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

## Migrating A Domain (SW-65)

SW-65 converted the domains in these steps. It is done: no migration wrapper is left.

1. **Edges first.** One serial step adds the three new edges to `DOMAIN_ALLOWLIST` and to the table in `invariants.md`, before any domain is converted.
2. **Waves.** A domain is converted after the domains whose new interfaces it types against. Wave 1, in parallel: rules, actors, resolution, cadence, campaign, game-system. Wave 2: narrative, which needs actors' `CharacterRepository` and campaign's `CampaignRepository`. Within a wave, type only against names that exist on the base branch; actors' existing service types keep their names when they become classes, so cadence can use them in wave 1.
3. **Per domain.** Convert each factory to a class (and an interface for a repository). Keep the factory as a one-line migration wrapper around `new X(…)` until the final step. Replace the domain's `ReturnType<typeof create…>` and `*Like`, `*Store` and `*Source` types as above, and its `*Deps` plus free functions with collaborator classes. Export the new names from `index.ts`.
4. **Hands off.** A converting agent does not edit `src/tools/`, `src/composition/`, `eslint/boundaries.mjs` or `docs/architecture/invariants.md`. The wrappers kept them compiling.
5. **Final serial step.** It removes the wrappers: each `createX(…)` in `src/composition/`, `src/use-cases/` and `tests/` becomes `new X(…)`, and `index.ts` exports the classes those construct as values until SW-66's modules take that over. It also replaces the `ReturnType<typeof create…>` uses outside the domain folders (`src/composition/`, `src/tools/context.ts`, `src/use-cases/`, and the two in `src/use-cases/authoring/examples/` that name actors' schema validator), the `*Like` types in `src/tools/context.ts`, `ToolTransactionRunner`, and campaign's `CharacterSummarySource`, whose replacement changes what composition passes.

Function-typed dependencies that composition filled with a rule (`removeCombatantsForSubject`, `resolveBlueprint`, `seedSubjectState`, `clearResources` and `clearEffects`, resolution's `getSubject`, `listGrantedPowerRefs`, the item and power validators) stayed until SW-66 turned them into ports and classes (see "Rules That Span Two Domains"). Done means these return nothing, and every injected dependency is typed as an interface, a class, a `Pick` of one, a port, a data type or a function, never an inline object type:

- `git grep -n "ReturnType<typeof create" src`
- `git grep -nE "type [A-Za-z]+(Like|Store|Source) = \{" -- src ':!src/domains/*/ports.ts' ':!src/infra/ai/adapters/codex/codex-client.ts'`
- `git grep -n "Migration wrapper" src`
