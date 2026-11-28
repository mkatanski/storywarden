# Testing NestJS code

Source: docs.nestjs.com "Fundamentals > Testing" and "Recipes > SWC" (Vitest section),
checked 2026-11-27. New Nest 12 projects use Vitest.

## Contents

- Where tests live
- Unit tests without Nest
- `Test.createTestingModule`
- Overriding providers and modules
- Running lifecycle hooks (and CQRS handler registration)
- Scoped providers in tests
- Vitest and decorator metadata
- Integration and e2e tests

## Where tests live

Tests sit next to the code they test, as `<file>.spec.ts`
(`start-encounter.handler.ts` → `start-encounter.handler.spec.ts`). The repo has no top-level
`tests/` folder. Tests that drive a whole app (the golden session, the MCP stdio
test) live in the Nx e2e project of that app (see the `nx` skill). Shared fakes and fixtures
go in a `testing/` folder of the library they fake, exported from a separate entry point so
production code cannot import them by accident.

## Unit tests without Nest

Domain classes (aggregates, value objects, factories without dependencies) are plain
TypeScript. Test them with `new`, no testing module:

```ts
it('advances the round', () => {
  const encounter = new Encounter('enc-1');
  encounter.advanceRound();
  expect(encounter.getUncommittedEvents()).toEqual([new RoundAdvancedEvent('enc-1', 1)]);
});
```

A handler with two or three port dependencies can also be built with `new` and fakes. Use the
testing module when the wiring itself is under test, or the class has many dependencies.

## `Test.createTestingModule`

```ts
import { Test, type TestingModule } from '@nestjs/testing';

describe('StartEncounterHandler', () => {
  let moduleRef: TestingModule;
  let handler: StartEncounterHandler;
  const encounters = new InMemoryEncounterRepository();

  beforeEach(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [CqrsModule.forRoot()],
      providers: [
        StartEncounterHandler,
        EncounterFactory,
        { provide: EncounterRepository, useValue: encounters }
      ]
    }).compile();

    handler = moduleRef.get(StartEncounterHandler);
  });

  afterEach(() => moduleRef.close());
});
```

`compile()` builds the module graph and returns a `TestingModule`, which is an application
context: `get`, `resolve`, `select`, `init`, `close` all work as in `application-context.md`.

## Overriding providers and modules

Start from the real module and replace only the edges:

```ts
const moduleRef = await Test.createTestingModule({ imports: [CombatModule] })
  .overrideProvider(EncounterRepository)
  .useValue(new InMemoryEncounterRepository())
  .overrideProvider(Clock)
  .useClass(FixedClock)
  .overrideModule(DrizzleCombatPersistenceModule)
  .useModule(InMemoryCombatPersistenceModule)
  .compile();
```

- `overrideProvider(token)` with `useValue`, `useClass` or `useFactory({ factory, inject })`
  replaces the provider everywhere it is injected.
- `overrideModule(module).useModule(other)` swaps a whole imported module. It matches by
  reference: for a dynamic module pass the same object the code imports; a fresh `forRoot()`
  call silently has no effect.
- `.useMocker((token) => ...)` creates a value for every dependency the module does not
  provide; pair it with `vi.fn()`. `REQUEST` and `INQUIRER` cannot be auto-mocked. Handy for a
  class with many collaborators, but explicit fakes of ports usually make clearer tests.
- `.setLogger(logger)` replaces the logger. Nest 12 adds `CapturingLogger` (from
  `@nestjs/testing`) with `assertLogged({ level, context, message, params })` and
  `assertNotLogged(...)`, for code whose logging is part of the contract.
- Prefer fakes of ports (in-memory repositories) over `vi.fn()` mocks of services. A fake
  checks behaviour; a mock checks calls.

## Running lifecycle hooks (and CQRS handler registration)

`compile()` does not run lifecycle hooks. Call `await moduleRef.init()` to run
`onModuleInit` and `onApplicationBootstrap`, and `await moduleRef.close()` to run the
shutdown hooks.

This matters for CQRS: `CqrsModule` registers the command, query and event handlers and the
sagas in its own `onApplicationBootstrap`. A test that calls `commandBus.execute(...)` on a
compiled but not initialized module fails with a "no handler found" error. Either `init()` the
module, or call the handler's `execute` directly.

## Scoped providers in tests

`moduleRef.get` cannot return request-scoped or transient providers. Use
`await moduleRef.resolve(Token)`, or share one instance across calls with a context id:

```ts
const contextId = ContextIdFactory.create();
moduleRef.registerRequestByContextId(sessionRequest, contextId); // what @Inject(REQUEST) receives
const turnContext = await moduleRef.resolve(TurnContext, contextId);
```

## Vitest and decorator metadata

Constructor injection by type needs `design:paramtypes`. Whether Vitest emits it depends on
the transform:

- **Vite 8 and later** transform TypeScript with Oxc, which emits decorator metadata when the
  tsconfig that governs the spec files sets `experimentalDecorators` and
  `emitDecoratorMetadata`. Without the type checker, Oxc falls back to `Object` for types it
  cannot compute, exactly where SWC does (the spike compared them case by case): a class
  imported as a value works, which is what DI needs. The repo's tests run on it. Nx's `@nx/nest` generators and the `nest new` ESM scaffold
  both rely on it: Nx refuses Vitest with Vite below 8
  (`packages/nest/src/utils/assert-vitest-supported.ts` in nrwl/nx 24.1), and the scaffold's
  `vitest.config.ts` has no SWC plugin, only `resolve: { tsconfigPaths: true }`.
- **Vite 7 and earlier** transform with esbuild, which drops the metadata. Dependencies are then
  silently `undefined`.
- **`unplugin-swc`** (the Nest docs' SWC recipe, and the fallback this repo's toolchain names)
  replaces the
  transform with SWC (it sets `esbuild: false, oxc: false`) and works on any Vite version:

```ts
// vitest.config.mts
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { globals: true, root: './' },
  plugins: [
    // Builds the test files with SWC, which emits decorator metadata.
    swc.vite({
      // Set explicitly so a .swcrc cannot switch the output to CommonJS.
      module: { type: 'es6' }
    })
  ]
});
```

- `unplugin-swc` reads the tsconfig nearest to each file (or the one in `tsconfigFile`). Only
  when that tsconfig sets `experimentalDecorators` does it turn on SWC's legacy decorators
  and `keepClassNames`, and it copies `emitDecoratorMetadata` into `decoratorMetadata`. So the
  `tsconfig.spec.json` (or whichever tsconfig governs the spec files) must set both options.
  Options passed as `jsc` to the plugin win over the derived ones.
- Vitest does not read `tsconfig` `paths`; resolve aliases with `resolve.alias` or a tsconfig
  paths plugin. In an Nx workspace with TS project references and package-manager workspaces,
  libraries resolve as packages and need no alias (see the `nx` skill).
- The repo uses Vite 8's Oxc transform with no plugin (`tools/build/vitest-project.ts`), and
  rolldown, also on Oxc, builds the apps; SWC is not installed. See `toolchain.md`.

Quick check that metadata is emitted: a test that builds a provider with one class-typed
constructor parameter through `Test.createTestingModule` and asserts the dependency is
defined. Keep one such test per library setup; it catches a broken transform at once.

## Integration and e2e tests

- **Module integration:** import the real feature module with an in-memory or temporary-file
  database, override only external edges (AI runtime, clock, randomness), `init()`, drive it
  through the application service or the buses.
- **App e2e:** start the real app from the app's e2e project: for the MCP server, spawn the
  process and talk stdio (or drive it in memory with `connectMcpClient`, see
  `cli-and-mcp.md`); for a CLI, run the built binary, or call its entry function with console
  spies as `apps/module-check/src/main.spec.ts` does (`CommandTestFactory` from
  `nest-commander-testing` applies only to a `nest-commander` CLI). The Nest CLI names e2e
  files `*.e2e-spec.ts` in a `test/` folder; in this repo e2e tests live in the Nx e2e project
  instead.
- Keep deterministic seeds for dice and ids so snapshots stay stable.
