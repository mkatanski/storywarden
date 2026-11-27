# Classes And Domain Modules

`src/` takes the shape of a NestJS app (classes, constructor injection, one module per domain) without the NestJS framework. The audit domain (`src/domains/audit/`) is the pilot, and the snippets below come from it. The other domains follow this page.

We do not use NestJS itself, because:

- tsx, vitest and esbuild cannot emit `emitDecoratorMetadata`, so injection by type would need SWC for the app, the tests and the MCP server process.
- Most wiring depends on run-time data: the system module a campaign is pinned to, and the session id. NestJS would not wire that part either.
- NestJS modules are empty decorated classes, which `@typescript-eslint/no-extraneous-class` rejects.

## Classes And Interfaces

**What is a class.** Anything that holds dependencies or prepared statements: repositories and services. Pure functions without dependencies stay exported functions (`collectOwnerAuditEntries`, `buildTurnExplanationDossier`). No factory returns an object literal of methods, and no type is derived with `ReturnType<typeof createX>`.

**The interface.**

- Every class that a module exports, or that another class receives in its constructor, implements a named interface. Other code depends on the interface, never on the class.
- It has the plain role name: `EventLog`, `TurnRepository`. It is an `interface`; data shapes stay `type`s.
- Methods use method syntax (`get(id: string): TurnRecord | null;`), not function-typed properties, so `unbound-method` also checks calls made through the interface.
- It sits at the top of its implementing class's file, with a doc comment. The domain's `index.ts` exports it with `export type`.

**The class.**

- Its name is the interface name with a prefix that says how it works: `Sqlite` when it runs SQL (`SqliteEventLog`), otherwise `Default` (`DefaultResolutionService`).
- It says `implements` and the interface.
- Dependencies are constructor parameters, written as `private readonly` parameter properties. A parameter used only inside the constructor is a plain parameter. Values the class is bound to (a campaign id, module definitions) come first, then collaborators.
- Prepared statements and collaborators are `private readonly` fields, assigned in the constructor body. A field initializer cannot read a parameter property: with `useDefineForClassFields` (our ES2023 target) it runs first, and `tsc` reports TS2729.
- Helpers that do not use `this` are module-level functions (`toAuditEventEntry`), not methods.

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

## File Names

- No NestJS suffixes (`.service.ts`, `.repository.ts`, `.module.ts`). Files stay in kebab-case, named after the interface they define: `event-log.ts` holds `EventLog` and `SqliteEventLog`. The role is already part of the name (`turn-repository.ts`), and many of our classes have no NestJS role (scopes, resolvers, projectors).
- A domain module lives in `<domain>-module.ts` (`audit-module.ts`). Scope modules live in `<domain>-campaign-module.ts` and `<domain>-session-module.ts`.
- When a class is split, its file keeps the name and the collaborators move into a folder of the same name. Inside, files are named by responsibility and classes carry the parent's prefix: `turn-repository/commands.ts` holds `TurnCommands`.

## Splitting A Large Class

The limits stay: 400 lines per file and 150 per function. A class that outgrows them is split by responsibility into collaborator classes, not into one class plus free functions that take a `*Deps` object.

- The main class keeps the interface and delegates. It builds its private collaborators itself, from the dependencies it already has. Private collaborators need no interface.
- A collaborator that two classes share, or that a test must replace, is built by the module and injected. Then it needs an interface.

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

- A repository method that checks and then writes, or writes several rows, wraps the work in `runInTransaction(this.db, () => …)` from `#infra/db/database.js`. A nested call becomes a savepoint.
- Never call `db.transaction(work)` directly. It only builds a wrapper, and a forgotten trailing `()` does nothing, silently.
- Classes that run no SQL never see `GameDb`. One that spans several repositories in one transaction receives the app's transaction runner (`storage.transaction` today).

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
- **Exports** public `readonly` fields typed as interfaces. What it builds but does not export stays a constructor local or a private field.

A module has no methods and no logic: no `if`, no loop, no arrow function. Because it has instance fields, `no-extraneous-class` accepts it; the rule only rejects classes that have nothing but a constructor, or only static members.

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

`index.ts` exports the module classes, the interfaces and data types (with `export type`), and pure functions. It does not export implementing classes, except those `src/composition/` still constructs while a domain has no modules yet. Tests construct a class through its file path (`#domains/audit/event-log.js`), which the test import rules allow.

## Scopes

| Scope    | Built once per                    | Inputs                                    | Holds                                                                                                                                                               | Today                                                   |
| -------- | --------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| app      | database connection               | `GameDb`, the data directory              | every repository, the event log, checkpoints, the rules index, the AI runtime                                                                                       | `openStorage`, and `openStorywarden` for the AI runtime |
| campaign | campaign and pinned system module | the campaign record, `LoadedSystemModule` | everything that reads module definitions or is bound to one campaign: character scope, resource, effect and recovery state, characters, narrative state, resolution | `createCampaignRuntime`                                 |
| session  | session                           | the session id, `getEventMetadata`        | cadence, checkpoint saving, the session audit, the tool context                                                                                                     | `createSessionRuntime`                                  |

- A class lives in the earliest scope whose inputs cover its constructor. If it needs the session id, session; if it needs the system module or a campaign id, campaign; otherwise app.
- Repositories are always app scope. They take campaign and session ids as method arguments.
- A domain has one module per scope it has classes in: `AuditModule` (app), `NarrativeCampaignModule` (campaign), `CadenceSessionModule` (session). A scope module receives its domain's module from the scope before.
- The composition root only builds the modules of each scope, in `DOMAIN_ALLOWLIST` order, and passes them to each other. In the pilot, `openStorage` builds `AuditModule` and keeps its old return shape:

```ts
const audit = new AuditModule(db);

return { …, repos: { …, turns: audit.turns, explanations: audit.explanations }, eventLog: audit.eventLog };
```

## Depending On Another Domain

The direction of the dependency decides who owns the interface:

- **Provider-owned (the default).** If the consumer may import the provider (the edge is in `DOMAIN_ALLOWLIST`, or the consumer is `tools/`, `use-cases/` or `composition/`), it depends on the interface the provider's `index.ts` exports. If the edge is missing and adding it keeps the domain graph acyclic, add it to `DOMAIN_ALLOWLIST` and to the table in `invariants.md`. One contract has one name.
- **Consumer-owned port (only against a cycle).** If the provider already depends on the consumer, directly or through other domains, the consumer defines a port: an interface in `<consumer>/ports.ts`, named for what the consumer needs, with only the methods it calls. If the provider's domain may import the consumer's, its class says `implements` and the port; otherwise it matches the port by shape. The composition root passes the provider in.
- Use `Pick<Interface, 'a' | 'b'>` instead of the whole interface when the consumer calls only some methods and its tests pass a fake with just those. The pilot types `ToolContext.eventLog` as `Pick<EventLog, 'append'>`, while the campaign domain's policy service takes the whole `EventLog`.
- Every `*Like` type becomes the provider's interface, a `Pick` of it, or a port. For example, cadence's `EventLogLike` becomes `Pick<EventLog, 'append'>`, with `audit` added to cadence's allowlist.
- A repository writes only its own domain's tables. It may read another domain's table in SQL to check a reference inside its own transaction: `TurnCommands` reads `sessions` and `campaigns`.

## Rules That Span Two Domains

- The domain whose state a rule changes owns the rule, as a class with its own tests. Removing an encounter entity also removes its combatants. The combatants are cadence state, so cadence owns `DefaultCombatantRemoval`. Actors, which removes the entity, may not import cadence, so actors owns the port `CombatantRemoval` and its entity service calls it. Cadence's class implements the port, and the composition root passes it to the actors module.
- A rule that only calls two domains in sequence and owns no state belongs to the use case that runs it.
- Never put a rule in the composition root. An anonymous function in `campaign-runtime.ts` is a rule with no owner and no tests.

## Methods Passed As Callbacks

`@typescript-eslint/unbound-method` reports a method passed around without its object. It applies to class methods, interface methods and object-literal methods alike.

- Prefer passing the object, typed as its interface, over passing one of its methods.
- Where a function is required, wrap the call in an arrow at the call site: `listScopedCharacterSummaries: () => characterScope.listSummaries()`.
- Do not declare methods as arrow-function fields, and do not use `.bind`. One kind of member keeps classes uniform, and only real methods can take method decorators.

## Test Fakes

- A fake is an object literal annotated with the interface, or with the `Pick` the consumer depends on:

```ts
const eventLog: Pick<EventLog, 'append'> = {
  append() {
    // …
  }
};
```

- No `as` casts to make a partial fake fit, and no subclasses of the real classes.
- A test of a class constructs it directly: `new SqliteEventLog(db)`.

## Migrating A Domain

Other domains are converted in parallel, one per branch (SW-65). To keep `src/composition/` and the tests free of merge conflicts:

1. Convert each factory to an interface and a class. Keep the factory as a one-line wrapper that returns the interface. The pilot's wrappers look like this:

```ts
/** Migration wrapper for SW-65: tests still call it. Removed with the other `createX` wrappers. */
export function createEventLog(db: GameDb): EventLog {
  return new SqliteEventLog(db);
}
```

2. Replace each `ReturnType<typeof createX>` with the interface, and each `*Like` type as described in "Depending On Another Domain".
3. Turn each `*Deps` object plus free functions into collaborator classes.
4. Export the interfaces from `index.ts`, next to the wrappers it already exports.

When every domain is converted, one serial step removes the wrappers. It replaces each `createX(…)` call in `src/composition/` and `tests/` with `new SqliteX(…)` or `new DefaultX(…)`, and `index.ts` exports the classes that composition then constructs. When the domains get their modules (SW-66), the modules construct the classes and `index.ts` stops exporting them. Done means that these return nothing:

- `git grep -n "ReturnType<typeof create" src`
- `git grep -n "Like = {" src/domains src/tools`
- `git grep -n "Migration wrapper" src`
