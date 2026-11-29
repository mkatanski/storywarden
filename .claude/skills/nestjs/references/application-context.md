# Standalone application contexts, lifecycle and shutdown

Source: docs.nestjs.com, "Standalone applications", "Fundamentals > Lifecycle events",
"Techniques > Logger"; `packages/common/services/console-logger.service.ts` in nestjs/nest.

None of this repo's apps serves HTTP. Each runs on a standalone application context of its
root module: the terminal app (`TuiModule`), the module-check CLI (`ModuleCheckModule`, which
parses its arguments with `node:util` `parseArgs`, not `nest-commander`; see `cli-and-mcp.md`)
and the MCP server.

## Contents

- Creating a context
- Getting providers out of it
- Lifecycle hooks
- Shutdown
- Logging in a terminal app or a stdio server
- What a context does not have

## Creating a context

```ts
// apps/tui/src/main.ts
const app = await NestFactory.createApplicationContext(TuiModule, {
  logger: false, // or a logger that does not write to stdout (see below)
  abortOnError: false // throw on bootstrap errors instead of calling process.exit(1)
});
try {
  await app.get(TuiRunner).run(); // the app's own entry point
} finally {
  await app.close(); // runs the shutdown hooks
}
```

- `createApplicationContext` builds the module graph, resolves every singleton, runs
  `onModuleInit` and `onApplicationBootstrap`, and returns an `INestApplicationContext`.
  It opens no port.
- `abortOnError: false` makes bootstrap errors reject the promise, so the app can print a
  proper message and set its own exit code; the default exits the process.
- The options parameter is typed as the class `NestApplicationContextOptions`, so this repo's
  lint (`no-unsafe-class-instance-assignment`) rejects an options literal. `@nestjs/common`
  exports the class from its index only as a type; build an instance from
  `@nestjs/common/interfaces/nest-application-context-options.interface`, as
  `apps/tui/src/main.tsx` does. In specs, `Test.createTestingModule` needs no options.
- When a provider fails at bootstrap, Nest closes nothing it already built, and the rejected
  promise gives no context to close. Make the provider that holds a resource (a connection) inject
  the providers that can fail, so they are built first, and keep fallible work out of the
  constructors and factories of the providers built after it.
- `bufferLogs: true` holds log lines until a custom logger is attached with `app.useLogger(...)`.
- Other options: `logger` (`LoggerService`, `LogLevel[]` or `false`), `autoFlushLogs`,
  `forceConsole`, `snapshot`, `preview`.
- The root module can be dynamic, built from process arguments:
  `NestFactory.createApplicationContext(McpServerModule.forSession(args))`.

## Getting providers out of it

| Call                                                    | Returns                                                        |
| ------------------------------------------------------- | -------------------------------------------------------------- |
| `app.get(Token)`                                        | a singleton from anywhere in the graph (non-strict by default) |
| `app.select(CombatModule).get(Token, { strict: true })` | a provider from that module only                               |
| `await app.resolve(Token, contextId?)`                  | a request-scoped or transient provider                         |
| `app.get(Token, { each: true })`                        | every instance registered under the token, as an array         |

For an abstract-class token, pass the type: `app.get<EncounterRepository>(EncounterRepository)`;
otherwise the result is `any`. For a dynamic module, `select()` takes the same object that was
imported.

Pull out one entry-point object (a runner, a facade, the tool registry) and let DI build the
rest. Calling `app.get` all over the app is a service locator in disguise.

## Lifecycle hooks

Implement the interface and the method on any provider, controller or module class:

| Hook (interface)                                                   | Called                                            |
| ------------------------------------------------------------------ | ------------------------------------------------- |
| `onModuleInit()` (`OnModuleInit`)                                  | after the host module's dependencies are resolved |
| `onApplicationBootstrap()` (`OnApplicationBootstrap`)              | after all modules are initialized                 |
| `onModuleDestroy()` (`OnModuleDestroy`)                            | first, on `app.close()` or a handled signal       |
| `beforeApplicationShutdown(signal?)` (`BeforeApplicationShutdown`) | after every `onModuleDestroy` settled             |
| `onApplicationShutdown(signal?)` (`OnApplicationShutdown`)         | last step of `app.close()`                        |

- Hooks may be `async`; Nest awaits them. Use them for work that needs the whole graph
  (warming caches, migrating a database) and for releasing resources (closing the SQLite
  connection, stopping child processes).
- Hooks are not called for request-scoped providers.
- Order across modules (Nest 12): module by module, by distance from the root module. The most
  deeply imported modules and global modules go first, the root module last, and each
  module's hooks are awaited before the next module starts. Shutdown hooks run in reverse.
- Order inside a module: providers are grouped by dependency depth, dependencies first;
  providers on the same level run their hooks concurrently (`Promise.all`); the module class's
  own hook runs last. Do not rely on the order of two independent providers.

## Shutdown

The destroy and shutdown hooks run when the code calls `app.close()`. They run on
`SIGTERM`/`SIGINT` only if the app opted in:

```ts
app.enableShutdownHooks(); // all 11 ShutdownSignal values, or pass a list: ['SIGINT', 'SIGTERM']
```

After the hooks ran, Nest re-raises the signal (`process.kill(process.pid, signal)`), or
calls `process.exit(0)` with `enableShutdownHooks(signals, { useProcessExit: true })`. The
listeners cost memory and can trigger max-listener warnings when many contexts share one
process (parallel tests), so they are off by default. `app.close()` itself does not end the
process; open handles (intervals, child processes, sockets) keep it alive.

For a CLI or a terminal app, an explicit `await app.close()` in a `finally` block (or on the
"quit" action) is usually clearer than signal listeners. An MCP stdio server should close the
context when its transport closes (stdin ends) as well as on signals.

In this repo the TUI (`apps/tui/src/main.tsx`) closes its context in a `finally`
block, on its forced exit, and through `enableShutdownHooks(['SIGTERM', 'SIGHUP', 'SIGINT'])`.
Ink reads the terminal in raw mode, so Ctrl+C arrives as a key press, not as SIGINT. Ink's
`signal-exit` listener acts only when it is the last listener of a signal, so on the first
delivery Nest closes the context, removes its listeners and raises the signal again, and on
that second delivery ink restores the terminal and the process ends with the signal (exit code
143 for SIGTERM, 129 for SIGHUP). module-check closes its context in a `finally` block and
listens to no signal: its check runs synchronously, so no handler could run before it ends. The
MCP server (`apps/mcp-server/src/launch.ts`) closes its context when the client closes stdin, and on
SIGTERM, SIGHUP and SIGINT through `enableShutdownHooks`.

## Logging in a terminal app or a stdio server

Nest's default `ConsoleLogger` writes `log`, `warn`, `debug` and `verbose` lines to
**stdout** (`error` and `fatal` go to stderr). That matters twice in this repo:

- The MCP server speaks JSON-RPC on stdout. One stray Nest log line breaks the protocol.
- The ink terminal app owns stdout for rendering. Log lines corrupt the screen.

So pass `logger: false`, or a logger that writes to stderr or to a file, to both.
`@nestjs/mcp` ships `McpStdioLogger` for exactly this (see `cli-and-mcp.md`); `nest-commander`
turns the logger off by default. `ConsoleLogger` also honours the `NEST_LOG_LEVEL` environment
variable, and Nest 12 prints structured log parameters by default (`structuredParams: false`
turns that off). A custom
logger implements `LoggerService` (`log`, `error`, `warn`, and optionally `debug`, `verbose`,
`fatal`) or extends `ConsoleLogger`. `ConsoleLogger` options include `prefix`, `json`, `colors`,
`timestamp` and `logLevels`.

## What a context does not have

Middleware, guards, interceptors, pipes and exception filters belong to the request pipeline
of an HTTP or microservice app. In a standalone context they do not run, even when registered
globally. Validate input explicitly in the presenter (for this repo: the MCP tool input schema).
