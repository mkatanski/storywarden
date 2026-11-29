# Modules, providers and dependency injection

Source: docs.nestjs.com, "Overview > Modules", "Fundamentals > Custom providers",
"Dynamic modules", "Injection scopes", "Module reference", "Circular dependency".

## Contents

- Modules
- Providers and custom providers
- Ports: abstract classes as injection tokens
- Why an interface cannot be a token
- The `import type` and decorator metadata trap
- Injection scopes
- `ModuleRef`
- Wiring run-time data (campaign and session scopes)
- Dynamic and global modules
- Circular dependencies
- Reading DI errors

## Modules

```ts
@Module({
  imports: [RulesModule], // modules whose exported providers this module uses
  providers: [CampaignsService, CampaignFactory],
  exports: [CampaignsService] // what importers of this module may inject
})
export class CampaignsModule {}
```

- A provider is private to its module unless the module exports it. A consumer must import
  the module that exports it; listing the provider again in the consumer's `providers`
  creates a second instance, which is almost always a bug.
- Calling `forRoot()` of a dynamic module again in another module also creates a second,
  separately configured instance. Configure it once and re-export the module class
  (`exports: [DatabaseModule]`) to share it.
- Modules are singletons. Every module that imports `RulesModule` gets the same instances.
- A module can re-export a module it imports (`exports: [RulesModule]`).
- A module class can inject providers in its constructor (for configuration), but a module
  cannot be injected.
- `@Global()` makes a module's exports injectable everywhere without importing it. Use it
  only for true infrastructure (config, database connection). Global modules hide
  dependencies from the module graph and from `@nx/enforce-module-boundaries`.

## Providers and custom providers

`providers: [CampaignsService]` is shorthand for `{ provide: CampaignsService, useClass: CampaignsService }`.

```ts
const providers: Provider[] = [
  { provide: EncounterRepository, useClass: DrizzleEncounterRepository }, // bind a port
  { provide: CLOCK, useValue: systemClock }, // a constant or a fake
  {
    provide: DATABASE, // async factory
    useFactory: async (config: DatabaseConfig) => openDatabase(config.file),
    inject: [DatabaseConfig] // or { token, optional: true }
  },
  { provide: LegacyEventLog, useExisting: EventLog } // alias to the same instance
];
```

- Non-class tokens are strings or symbols and need `@Inject(TOKEN)` at the injection site.
  Prefer a `Symbol` (or an abstract class) to a string, and export the token from one file.
- Nest awaits an async `useFactory` before it builds anything that depends on it, so I/O
  like opening a database belongs in a factory, not in a constructor.
- `@Optional()` makes a missing dependency `undefined` instead of an error. Since Nest 12, a
  subclass that declares its own constructor must repeat `@Optional()`.
- Export a custom provider by its token: `exports: [EncounterRepository]` or `exports: [DATABASE]`.

## Ports: abstract classes as injection tokens

An abstract class exists at run time, so it works as a token, and TypeScript still checks the
implementation against it. Consumers inject the port by type, with no `@Inject()`.

```ts
// application/ports/encounter.repository.ts
export abstract class EncounterRepository {
  abstract findById(id: string): Promise<Encounter | null>;
  abstract save(encounter: Encounter): Promise<void>;
}

// infrastructure/persistence/drizzle/drizzle-encounter.repository.ts
@Injectable()
export class DrizzleEncounterRepository extends EncounterRepository {
  constructor(private readonly db: DrizzleDatabase) {
    super();
  }
  async findById(id: string): Promise<Encounter | null> { /* ... */ }
  async save(encounter: Encounter): Promise<void> { /* ... */ }
}

// the module binds the port
providers: [{ provide: EncounterRepository, useClass: DrizzleEncounterRepository }]

// application/commands/start-encounter.handler.ts
constructor(private readonly encounters: EncounterRepository) {}
```

In this repo the implementation `extends` the port. typescript-eslint's
`no-unsafe-class-instance-assignment` (in `strictTypeChecked` since 8.74) reports any value used
where an instance of a class is expected unless that class or a subclass created it, so an
implementation that only `implements` the port fails wherever it is passed as the port, and so
does an object literal (a fake in a spec included: write a small subclass). Nest's own wiring
never trips it, but specs hand instances over by hand. The rules
(`docs/architecture/design.md`, section 4.2):

- A port has abstract members only: no constructor, no fields, no concrete methods.
- An adapter extends exactly one port, calls `super()` first, and marks each member `override`.
- A class that serves several ports extends none of them. Each port gets a thin adapter that
  extends it and delegates to the class, bound with `useClass`, not `useExisting` with the class:
  `{ provide: CombatSystemSource, useClass: RegistryCombatSystemSource }` over `GameSystemRegistry`.
- A value Nest provides under a class token is an instance of that class, built with `new`, not a
  plain object of its shape (`AppConfig`, `DatabaseOptions`).
- The rule treats values of mapped types, zod's inferred types among them, as instances. Do not
  lean on that gap; build the instance.

The Nest docs recommend exactly this ("Abstract classes, unlike interfaces, exist at runtime.
You can use an abstract class as both the TypeScript contract and the DI token").

`app.get()` and `moduleRef.get()` cannot infer the type of an abstract token (their signature
expects a concrete `Type<T>`), so they return `any`. Pass the type argument, or
`strictTypeChecked` flags the unsafe use:

```ts
const encounters = app.get<EncounterRepository>(EncounterRepository);
```

## Why an interface cannot be a token

TypeScript erases interfaces and type aliases at compile time ("An interface can describe the
shape of a dependency, but it can't serve as a DI token by itself", Nest docs). Nest reads
constructor parameter types from the `design:paramtypes` metadata that the compiler emits; for
an interface-typed parameter that metadata is `Object`, which carries no identity. So either
the port is an abstract class (preferred here), or it stays an interface and every injection
site uses `@Inject(ENCOUNTER_REPOSITORY)` with a symbol token.

## The `import type` and decorator metadata trap

Injection by type works only when the compiler emits `design:paramtypes` metadata
(`emitDecoratorMetadata`, with legacy `experimentalDecorators`) and the class used as a
parameter type is a real run-time value at that point. Three ways it breaks:

1. **`import type { CampaignsService }`** in a file whose constructor injects it. The import is
   erased, `tsc` emits `Function` as the parameter type, and Nest reports
   `Nest can't resolve dependencies of the X (?). Please make sure that the argument Function at index [0] is available in the XModule module.`
   Import injected classes with a value import: `import { CampaignsService } from '...'`. A
   value import is kept even under `verbatimModuleSyntax` and `isolatedModules`.
   The same goes for `export type { CampaignsService }` in a barrel: a class that is an
   injection token must be exported as a value.
2. **Lint auto-fixes.** typescript-eslint's `consistent-type-imports` turns an import that is
   only used in type positions into `import type`, which causes (1). If the rule is on, tell it
   about decorator metadata (see `toolchain.md` for the exact option) or keep it off.
3. **A compiler that does not emit metadata.** esbuild, tsx and Vitest on Vite 7 or older do
   not emit `design:paramtypes`. Nest 12 logs a warning ("The X has no decorator metadata, so
   nothing says what to inject as the argument at index [i], and it will be undefined") and
   builds the class with `undefined` dependencies; the failure shows up later as
   `Cannot read properties of undefined`. Use `tsc`, SWC (with `decoratorMetadata: true`) or
   Vite 8's Oxc transform for anything Nest instantiates, including tests (see `testing.md` and
   `toolchain.md`).

A `@Inject(Token)` on the parameter does not depend on metadata, so it also works around (1)
and (3), at the price of noise at every injection site.

With `isolatedModules`, a value import of an _interface_ used in a decorated constructor is a
compile error (TS1272): import interfaces with `import type`, classes with `import`.

## Injection scopes

| Scope             | Instances                                | Notes                                                                    |
| ----------------- | ---------------------------------------- | ------------------------------------------------------------------------ |
| `Scope.DEFAULT`   | one per application (singleton)          | the default; use it unless you need otherwise                            |
| `Scope.REQUEST`   | one per request or per manual context id | bubbles up: every provider that depends on it becomes request-scoped too |
| `Scope.TRANSIENT` | a new instance for each consumer         | does not bubble up                                                       |

```ts
@Injectable({ scope: Scope.REQUEST })
export class TurnContext {
  constructor(@Inject(REQUEST) readonly session: SessionRequest) {}
}
```

- Lifecycle hooks (`onModuleInit` and the rest) are not called for request-scoped providers.
- The Nest docs suggest `AsyncLocalStorage` (or `nestjs-cls`) instead of request scope when the
  goal is only to carry context through a call chain.
- Durable providers (`@Injectable({ scope: Scope.REQUEST, durable: true })` plus a
  `ContextIdStrategy`) share one sub-tree per tenant; meant for multi-tenant HTTP apps.

## `ModuleRef`

Inject `ModuleRef` to look providers up dynamically:

- `moduleRef.get(Token)` returns a static (singleton) instance from the current module;
  `{ strict: false }` searches the whole application. It cannot return scoped providers.
- `await moduleRef.resolve(Token, contextId?)` builds scoped (request or transient)
  providers. Calls with the same `contextId` share one DI sub-tree.
- `await moduleRef.create(SomeClass)` instantiates a class that is not registered as a provider,
  with its dependencies injected.

```ts
const contextId = ContextIdFactory.create();
this.moduleRef.registerRequestByContextId(sessionRequest, contextId); // what @Inject(REQUEST) receives
const tools = await this.moduleRef.resolve(SessionScopedTools, contextId);
```

## Wiring run-time data (campaign and session scopes)

Much of the code depends on run-time data: the campaign's pinned system module, the session id,
the current turn. Nest has several ways to wire that. This repo uses option 1 for services,
handlers and tools (every provider is a singleton, and a tool method takes the call's session, or
the MCP client's connection, as a parameter), and option 4 for each app's root module
(`docs/architecture/design.md`, section 5):

1. **Stateless singletons plus explicit context.** Services stay singletons and receive the
   campaign or session context as method arguments, or a singleton factory builds plain
   session objects (`sessions.open(sessionId)`). Simple, testable, no scope bubbling. In this
   repo the context values carry only identity (campaign id, pin, session id, turn): data derived
   from the pin comes through a port, and data one call uses is an input of that call
   (`docs/architecture/design.md`, section 5.2).
2. **Context in `AsyncLocalStorage`.** Singletons read the current session from an async
   local store that the session entry point fills; no scope bubbling, but the dependency is
   implicit.
3. **A manual DI sub-tree per session.** Session providers are `Scope.REQUEST`; the session
   starter creates a context id, registers the session data with
   `registerRequestByContextId`, and resolves the root with `moduleRef.resolve(..., contextId)`.
   Scope bubbles up and lifecycle hooks do not run on those providers.
4. **One application context per process.** The root module can be a dynamic module built from
   the process arguments, and every provider stays a singleton. The repo's MCP server does this
   with `McpServerModule.forRoot(paths)` (`apps/mcp-server/src/mcp-server.module.ts`), which
   imports `PlayModule.forRoot` on the database file of its paths; the session its client opened
   travels as a value in the client's connection (option 1).
5. **A child application context per session** (`NestFactory.createApplicationContext` of a
   session module, with shared singletons passed in by `useValue`). Heavier; rarely needed.

## Dynamic and global modules

Community conventions for the static method name:

- `register(options)`: configure the module for this one consumer.
- `forRoot(options)`: configure once for the whole application.
- `forFeature(options)`: per-consumer settings on top of what `forRoot` configured.
- `*Async` variants take `useFactory` / `useClass` / `useExisting` plus `inject` / `imports`.

`ConfigurableModuleBuilder` generates the boilerplate:

```ts
// combat.module-definition.ts
export interface CombatModuleOptions { driver: 'drizzle' | 'in-memory' }

export const { ConfigurableModuleClass, MODULE_OPTIONS_TOKEN, OPTIONS_TYPE, ASYNC_OPTIONS_TYPE } =
  new ConfigurableModuleBuilder<CombatModuleOptions>()
    .setClassMethodName('forRoot')                         // forRoot/forRootAsync instead of register/registerAsync
    .setFactoryMethodName('createCombatOptions')           // what a useClass/useExisting factory implements (default create())
    .setExtras({ isGlobal: false }, (definition, extras) => ({ ...definition, global: extras.isGlobal }))
    .build();

// combat.module.ts
@Module({ providers: [CombatService], exports: [CombatService] })
export class CombatModule extends ConfigurableModuleClass {}

// a provider reads the options
constructor(@Inject(MODULE_OPTIONS_TOKEN) private readonly options: CombatModuleOptions) {}
```

- Extras such as `isGlobal` are not part of the value behind `MODULE_OPTIONS_TOKEN`.
- The async options take `imports`, `useFactory` with `inject`, `useClass`, `useExisting` and
  `provideInjectionTokensFrom`; `useFactory`, `useClass` and `useExisting` are mutually exclusive.
- To extend a generated method: `static forRoot(options: typeof OPTIONS_TYPE): DynamicModule { return { ...super.forRoot(options) /* , more */ }; }`.

A hand-written dynamic module returns `{ module, imports, providers, exports, global }` from
a static method; see the `withInfrastructure` example in `ddd-feature-layout.md`.

## Circular dependencies

Avoid them; they usually mean a responsibility sits in the wrong module. If one is
unavoidable, use `forwardRef(() => OtherService)` with `@Inject(forwardRef(...))` on both
sides, or `forwardRef(() => OtherModule)` in both modules' `imports`. The order of
instantiation is then indeterminate.

Barrel files cause the most surprising cycles: the Nest docs say "Avoid barrel files for module
and provider classes", because a class imported through a barrel can be `undefined` at
decoration time. In this repo each library keeps its `index.ts` as its public API for other
libraries, but code inside a library imports its siblings by relative path, never through its
own `index.ts`.

## Reading DI errors

`Nest can't resolve dependencies of the EncounterService (?, Clock). Please make sure that the argument EncounterRepository at index [0] is available in the CombatModule context.`

Check in this order:

1. Is the token provided in `CombatModule`, or exported by a module that `CombatModule` imports?
2. Does it say `Object`? The parameter type is an interface or type alias.
3. Does it say `Function`? The class was imported with `import type`.
4. Does it say the dependency "appears to be undefined at runtime" (with the `import type`
   hint)? Usually a circular import between files or through a barrel; sometimes a type-only
   import under a per-file compiler.
5. A warning that "X has no decorator metadata", or dependencies that are `undefined` at run
   time? The code was compiled without decorator metadata (esbuild, tsx, Vitest on Vite 7 or
   older).
