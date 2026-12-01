# Modules, ports and run-time context

How a library is wired into Nest, how ports and adapters are written, how a provider learns which
campaign or session a call is about, and how a library depends on another one. Read it when you
add a provider, a port or a binding, depend on another context, or touch an application context.
The design is sections 4 and 5 of `docs/architecture/design.md`; the framework facts are in the
`nestjs` skill (`references/modules-and-di.md`, `references/application-context.md`).

## Contents

- One Nest module per library
- The module spec
- Ports are abstract classes
- The `import type` trap
- Providers are singletons; the call carries the context
- `GameSystemRegistry` and the system ports
- Ports implemented by a later library
- Depending on another context
- Rules that span two contexts
- Constructors
- Methods passed as callbacks, and decorators
- Application contexts and shutdown

## One Nest module per library

Each context library has one module, `<Context>Module` in `src/<library>.module.ts`:

```ts
@Module({
  imports: [AuditModule], // a rules lookup is logged to the event log
  providers: [
    { provide: RulesRepository, useClass: DrizzleRulesRepository },
    IndexRulesPackHandler,
    LookUpRulesHandler,
    // … the other handlers
    RulesTools
  ],
  exports: [RulesRepository, RulesTools]
})
export class RulesModule {}
```

- It binds each port directly, `{ provide: Port, useClass: Adapter }`. There is one adapter per
  port; specs replace one with `overrideProvider` or a port subclass.
- It lists its command and query handlers in `providers` and exports none of them: the buses of
  the root module's `CqrsModule` find them when the context bootstraps.
- It exports only what another module injects: ports other contexts write through (audit's
  `EventLogRepository`), the services another context calls inside its own transaction
  (characters' `CharacterEffectExpiry`), and its tool classes, which play's `ToolRegistries`
  injects.
- It imports another context module only for a provider its own providers inject, and says why
  in a comment on `imports`.
- Global modules: `ConfigModule` and `DatabaseModule` (core), `CqrsModule.forRoot()` (one per
  application context, in its root module), play's `ContextPortsModule`, and the
  `*PortsModule.forSpec` modules of the libraries' `testing/` folders. Nothing else is global.
- The database is the abstract class `GameDatabase` (the connection) and `DrizzleDatabase` (the
  Drizzle client on it); never a string or symbol token.
- `index.ts` exports injectable classes as values, never with `export type`, because Nest needs
  the class at run time.

## The module spec

Every library has `<library>.module.spec.ts`. It compiles the module with
`Test.createTestingModule` on an in-memory `DatabaseModule`, with a small `@Injectable()`
consumer in the testing module's `providers` that injects every export, and drives the exports
once. `moduleRef.get` also finds providers the module does not export, so only that consumer
proves the exports: a missing one fails the compile with "Nest can't resolve dependencies". The
spec provides the ports another library implements with the library's own
`*PortsModule.forSpec(...)` and imports `CqrsModule.forRoot()` for the handlers. Close every
compiled module in `afterEach`, as `audit.module.spec.ts` does. Each app has a spec that creates
its root module's context.

## Ports are abstract classes

A port is an `abstract class`: the TypeScript contract and the injection token at once. Nest
cannot inject an interface, because interfaces are erased.

```ts
// libs/audit/src/application/ports/event-log.repository.ts
/** The append-only log of everything that happened in a session, with each entry's visibility. */
export abstract class EventLogRepository {
  abstract append(
    sessionId: string,
    kind: string,
    payload: unknown,
    options: AppendEventOptions // { visibility; turn: TurnMetadata | undefined; settlesFailedTurn? }
  ): number;
  abstract checkTurn(sessionId: string, turn: TurnMetadata): void;
  abstract listRecent(sessionId: string, limit?: number): AuditEventEntry[];
  abstract listOwnerAudit(sessionId: string): AuditEventEntry[];
  abstract listOwnerAuditOfTurn(sessionId: string, turnId: string): AuditEventEntry[];
  abstract hasEvent(sessionId: string, kind: string): boolean;
}
```

- **Abstract members only**: no constructor, no fields, no concrete methods. Use method syntax
  (`abstract get(id: string): X;`), so `unbound-method` checks calls through it. The types its
  signatures name sit in the port file or in `domain/`, never in `infrastructure/`.
- **An adapter extends exactly one port**, calls `super()` first, and marks each member
  `override`. `@typescript-eslint/no-unsafe-class-instance-assignment` rejects any other value
  where the port is expected: an object literal, or a class that only `implements` it.
- **A class that serves several ports extends none.** `GameSystemRegistry` answers every system
  port; each port gets a thin adapter that extends it and delegates, bound with `useClass`,
  never `useExisting` on the shared class.
- **A value under a class token is an instance of that class**, built with `new`
  (`new GameSystemsOptions(systemsRoot)`, `new DatabaseOptions(file)`), not a plain object.
- `app.get()` returns `any` for an abstract token; pass the type:
  `app.get<EventLogRepository>(EventLogRepository)`.
- A data shape a port returns (a module's `CombatSystem`, the advancement provider contract) is
  an interface or type, not a port: nothing injects it.

## The `import type` trap

Nest reads constructor parameter types from the metadata `emitDecoratorMetadata` emits. If a
parameter's class is imported with `import type` (or a barrel exports it with `export type`),
the import is erased and the metadata says `Object`, and the context fails at bootstrap with
"Nest can't resolve dependencies of X (?, …)". So import every injected class as a value, export
injectable classes as values, and never let an auto-fix turn those imports into type imports.
The local ESLint rule `local/no-type-import-injection` (`eslint/no-type-import-injection.mjs`)
reports it; aliases and unions of a class also lose it and lint cannot see those, which is why
every module has a module spec.

## Providers are singletons; the call carries the context

There are no request or session scopes. Every provider is a singleton of its application
context, and a method that is about a campaign or session takes it as its first parameter, or
inside the command or query it handles:

```ts
// libs/shared/src/domain/play-context.ts
export interface CampaignContext {
  readonly campaignId: string;
  readonly system: SystemModulePin; // { systemModuleId, systemModuleVersion }
}
export interface SessionContext extends CampaignContext {
  readonly sessionId: string;
  readonly turn?: TurnMetadata; // { turnId, policyVersionId }
}
```

- **A context value carries only identity**: the campaign id, the pin, the session id and the
  turn. No library extends these interfaces.
- **The pin travels with the campaign id**, so a context resolves its definitions without
  reading the campaigns table (characters may not import campaigns).
- **Data derived from the pin comes through a port** that `ContextPortsModule` binds (the system
  definitions, characters' `CharacterRulesLookups`). Tests replace such data through the port
  binding, never through the context value.
- **Data one call uses is an input of that call** (the draft agent's suggestion is part of
  `StartCharacterDraftCommand`).
- **`session.turn` is read at the call.** `libs/play/src/application/play-contexts.ts` builds the
  values; the session's `turn` is a getter. The live session reads its turn in progress, begun or
  implicit, from memory (`LiveSessionRuntimes.turnOf`); no turn travels through a file. The MCP
  server process has no turn yet. Each event carries the turn current at its append. `EventLogRepository.append` requires the turn next to the
  visibility, so every append names `session.turn` or, for an event that belongs to no turn,
  `turn: undefined` (`cqrs.md`).
- **A live session's commands carry the exact session value `OpenLiveSessionCommand` returned.**
  `LiveSessionRuntimes` keys the session's internal GM (none for an external GM) and its turn in
  progress by that object; a copy of it is not a live session. The tools of its GM, internal or
  external (`GmToolRegistries`), run each call on that value as one turn change (`TurnChanges`).
- Repositories take plain ids.

## `GameSystemRegistry` and the system ports

`GameSystemsModule` provides `GameSystemRegistry`. Its `get(pin)` returns the validated loaded
module of a pin, loading it once per process and caching it by `<id>@<version>`; loading stays
contained under the systems root. Contexts may not import game-systems (it imports them), so
each context that reads definitions owns a port with `abstract get(pin: SystemModulePin)`:

| Context      | Port                     | Returns            |
| ------------ | ------------------------ | ------------------ |
| `characters` | `CharactersSystemSource` | `CharactersSystem` |
| `combat`     | `CombatSystemSource`     | `CombatSystem`     |
| `checks`     | `ChecksSystemSource`     | `ChecksSystem`     |
| `narrative`  | `NarrativeSystemSource`  | `NarrativeSystem`  |
| `rules`      | `RulesSystemSource`      | `RulesSystem`      |

game-systems implements each with `Registry<Context>SystemSource` in
`infrastructure/system-sources/`, which delegates to the registry. A handler calls
`this.systems.get(session.system)` where it needs the definitions. A singleton that needs
something compiled per pin caches it by pin (narrative's `NarrativeKindCatalogs`, characters'
`FileSystemCharacterSchemas`).

## Ports implemented by a later library

Some ports point up the dependency chain: the system ports and `AdvancementProviders` are
implemented by game-systems, and characters' `CombatantRemoval` and `SessionEncounters` by
combat's `CombatantRemover` and `CombatSessionEncounters`.
A module cannot import a module that imports it, and the TypeScript import would be a cycle. So
play, which depends on every context, binds them in `ContextPortsModule`
(`libs/play/src/context-ports.module.ts`), a global module of aliases only:

```ts
// libs/play/src/context-ports.module.ts (abridged)
static forRoot(gameSystems: DynamicModule, rulesLookups?: CharacterRulesLookups): DynamicModule {
  return {
    module: ContextPortsModule,
    imports: [gameSystems, CombatModule],
    providers: [
      { provide: AdvancementProviders, useExisting: BuiltInAdvancementProviders },
      { provide: CombatantRemoval, useExisting: CombatantRemover },
      { provide: SessionEncounters, useExisting: CombatSessionEncounters },
      { provide: CombatSystemSource, useClass: RegistryCombatSystemSource },
      // … one Registry*SystemSource per context
      rulesLookups
        ? { provide: CharacterRulesLookups, useValue: rulesLookups }
        : { provide: CharacterRulesLookups, useClass: RegistryCharacterRulesLookups }
    ],
    exports: [/* every port above */]
  };
}
```

`PlayModule` passes the same `GameSystemsModule.forRoot(...)` it imports, so both share one
registry. `characterRulesLookups` is an option of `PlayModule.forRoot` and
`McpServerModule.forRoot` that only specs pass. When you add such a port, bind it here in
the same change, or the context fails at bootstrap; the library's module spec binds it with its
`*PortsModule.forSpec`.

## Depending on another context

- **The provider exports the contract (the default).** If the consumer may import the provider
  (the edge exists in `eslint.config.mjs`, or the consumer is play), it depends on the
  provider's port, command, query or class. If the edge is missing and adding it keeps the graph
  acyclic, add it. One contract has one name.
- **The consumer owns a port only against a cycle.** If the provider already depends on the
  consumer, the consumer defines a port in its `application/ports/`, named for its need, and the
  provider's adapter extends it; play binds it (above). System-specific code in `libs/plugins/`
  only ever implements ports.
- **A repository writes only its own context's tables.** It may read another context's tables
  for joins and reference checks without an edge (`TurnCommands` checks `sessions` and
  `campaigns`).
- **Dispatch another context's command or query** when you only need its behaviour (play's
  handlers dispatch campaigns', characters' and audit's commands). Call another context's
  exported service directly only when the work must run inside your transaction (combat calls
  characters' `CharacterEffectExpiry` and `RecoveryStateService` inside its own).
- Every context appends to audit's shared `EventLogRepository` inside its own transaction.

## Rules that span two contexts

The context whose state a rule changes owns the rule, as a named class with its own spec.
Removing an encounter entity also removes its combatants. Combatants are combat state, so combat
owns `CombatantRemover`; characters removes the entity and may not import combat, so characters
owns the port `CombatantRemoval`, which `CombatantRemover` extends and `ContextPortsModule`
binds. A rule that only calls two contexts in sequence and owns no state belongs to the handler
that runs it. A rule never sits in a module file or in play's wiring.

## Constructors

- An `@Injectable()` class takes each dependency positionally as a `private readonly` parameter
  property, typed as its class or port, however many there are: Nest injects by type.
- A plain class with more than three dependencies, or two of the same type, takes one named deps
  object, `<Class>Deps`.
- Assign fields in the constructor body. A field initializer cannot read a parameter property:
  with `useDefineForClassFields` it runs first (TS2729).
- A constructor does no I/O and nothing that can fail on the environment. It may validate input
  and build lookup maps. A class that needs I/O before it exists gets a factory that does the
  I/O and then calls `new`: `createCharacterSchemaValidator` reads its schema file, and
  `DatabaseModule`'s factory calls `SqliteGameDatabase.open`, which opens and migrates the
  database and closes the connection again when a migration throws.
- A function-typed parameter is fine for a value read at each call (the turn reader of a session
  context). Every other dependency is an object.
- A helper that does not use `this` is a module-level function, not a method.

## Methods passed as callbacks, and decorators

- `@typescript-eslint/unbound-method` reports a method passed without its object. Pass the
  object, typed as its port or a `Pick` of its class, or wrap the call in an arrow at the call
  site. No arrow-function fields as methods and no `.bind`: only real methods take decorators.
- Decorators are legacy decorators with metadata (`experimentalDecorators`,
  `emitDecoratorMetadata` in `tsconfig.base.json`), compiled by Oxc in the bundles and specs. The
  repo's own decorator is `@Tool` (`mcp-tools.md`). There is no `@Transactional`: it would need a
  public `db`, wraps only whole methods and hides the transaction; use `TransactionRunner`
  (`persistence.md`).

## Application contexts and shutdown

One process creates one application context, from its app's root module:

- **TUI**: `TuiModule` imports `PlayModule.forRoot` with the TUI's environment and paths, and
  `ai: AiModule` (from `@storywarden/play/ai-providers`), the configured provider's adapter, so
  the context refuses to start without `STORYWARDEN_PROVIDER`; every onboarding handle, session
  handle and studio of the facade shares the context and its agent runtime. It closes on exit, on the forced exit, and on SIGTERM, SIGHUP or SIGINT.
- **MCP server**: `McpServerModule.forRoot(paths)` imports `PlayModule` on the database file and
  systems root of its paths, with an empty environment: the client's model is the GM, so it passes
  `ai: AgentRuntimeModule.forRuntime(new UnconfiguredAgentRuntime(MCP_SERVER_RUNS_NO_GM))`, which
  rejects every run, saying the server runs no GM of its own, and keeps every provider adapter and
  SDK out of its bundle. Its `StdioServer` injects play's
  exported `HostToolRegistries` and holds the tools of its one connection; the connection, which
  holds the campaign and session the client plays, is a value, never a provider. It closes when
  the client closes stdin, on SIGTERM, SIGHUP or SIGINT, or when it cannot serve, and closes the
  database in a synchronous `exit` listener when a host ends the process at once.
- **module-check**: `ModuleCheckModule`, game-systems and the buses, no database.
- **Specs**: play's `testing/` creates contexts (`testing.md`).

Bootstrap order matters because Nest closes nothing when a provider fails at bootstrap:
`PlayModule` builds the agent runtime before the database opens, so a missing (where `AiModule`
needs one) or bad AI configuration never leaves a connection open. The connection is the one resource a context
holds; `SqliteGameDatabase` closes it in `onModuleDestroy`, and closing a context twice is safe.
Keep new fallible work out of bootstrap after the database, or make it close what it opened.
