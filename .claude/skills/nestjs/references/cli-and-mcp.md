# CLIs with `nest-commander`, MCP servers with `@nestjs/mcp`

Sources: docs.nestjs.com "Recipes > nest-commander" and "MCP" (overview, primitives,
transports, testing, migration); nest-commander.jaymcdoniel.dev; the published packages.
Checked 2026-11-27: `nest-commander` 3.21.0, `nest-commander-testing` 3.6.0, `@nestjs/mcp` 0.0.5.

What this repo uses (`docs/architecture/design.md`, section 10): `module-check` runs on a
plain Nest application context and parses its arguments with `node:util` `parseArgs`, not
`nest-commander` (70 ms faster to start, no CommonJS dependency, no override); the MCP server
is an own thin wrapper over the MCP SDK, not `@nestjs/mcp`, because of the registration, order
and error points below. The rest of this file describes both libraries in case that changes.

## Contents

- `nest-commander`: commands, options, bootstrapping
- `nest-commander`: testing
- `nest-commander`: compatibility notes
- MCP on Nest: what exists
- `@nestjs/mcp`: module, tools, stdio
- `@nestjs/mcp`: results, errors, testing
- If the repo switches to `@nestjs/mcp`

## `nest-commander`: commands, options, bootstrapping

```ts
// apps/module-check/src/check.command.ts
interface CheckOptions {
  json?: boolean;
}

@Command({
  name: 'check',
  arguments: '[module]', // e.g. srd5e-basic@1.0.0; omit to check every module
  description: 'Validate a system module and run its examples'
})
export class CheckCommand extends CommandRunner {
  constructor(private readonly checker: ModuleChecker) {
    super();
  }

  async run(passedParams: string[], options: CheckOptions = {}): Promise<void> {
    const report = await this.checker.check(passedParams[0]);
    console.log(options.json === true ? JSON.stringify(report) : formatReport(report));
    process.exitCode = report.ok ? 0 : 1;
  }

  @Option({ flags: '--json', description: 'Print the report as JSON' })
  parseJson(): boolean {
    return true;
  }
}

// apps/module-check/src/main.ts
await CommandFactory.run(ModuleCheckModule, { logger: false });
```

- A command is a provider: list it in a module's `providers`. It gets constructor injection
  like any provider.
- `run(passedParams, options)`: positional arguments as strings, and the options object built
  by the `@Option` parser methods.
- Decorators: `@Command`, `@SubCommand` (register the parent with `subCommands: [...]`),
  `@RootCommand`, `@DefaultCommand`, `@Option` (fields `flags`, `description`,
  `defaultValue`, `required`, `choices`, `env`), `@OptionChoiceFor`, `@Help('before')` (or
  `'after'`, ...), `@InjectCommander()`. Interactive prompts use `@QuestionSet`, `@Question`
  and the injectable `InquirerService`.
- `CommandFactory.run(rootModule, options)` creates an application context, runs the command,
  and closes the context in a `finally`. `runWithoutClosing()` returns the context instead.
  Options extend the application context options with `errorHandler`,
  `serviceErrorHandler`, `cliName`, `version`, `enablePositionalOptions`,
  `enablePassThroughOptions`, `outputConfiguration`, `helpConfiguration`, `completion`.
- The logger is off by default; pass a `LoggerService`, a `LogLevel[]` or `false`.
- Set `process.exitCode` rather than calling `process.exit()`, so the context closes cleanly.

## `nest-commander`: testing

```ts
import { CommandTestFactory } from 'nest-commander-testing';

const commandModule = await CommandTestFactory.createTestingCommand({
  imports: [ModuleCheckModule]
})
  .overrideProvider(ModuleChecker)
  .useValue(fakeChecker)
  .compile();

await CommandTestFactory.run(commandModule, ['check', 'srd5e-basic@1.0.0', '--json']);
```

`CommandTestFactory.setAnswers([...])` feeds interactive prompts. The package's own examples use
Jest spies; with Vitest use `vi.spyOn`.

## `nest-commander`: compatibility notes

- Third-party, maintained by Jay McDoniel; active (3.21.0 on 2026-08-31 moved to NestJS 12),
  about a million downloads a week.
- **CommonJS package.** It `require`s the ESM-only Nest 12 packages through `require(esm)`
  (Node 20.19+ / 22.12+). The toolchain spike (`docs/history/architecture/2026-11-nestjs-nx-spike.md`)
  ran 3.21 from an ESM build on Nest 12: named imports,
  `--help` and injection by type work.
- **Peer-dependency warning.** It pins `@golevelup/nestjs-discovery@7.0.3`, whose peers allow
  only Nest 11, so `npm install` with Nest 12 prints `ERESOLVE overriding peer dependency`
  (upstream issue #1259). Discovery 7.1.0 accepts Nest 12, and an npm `overrides` entry that
  pins it silences the warning.

## MCP on Nest: what exists

| Package                                                     | Who                                                 | Notes                                                                                                                                                                     |
| ----------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@nestjs/mcp`                                               | official (Nest core team), first release 2026-11-04 | Nest 12, ESM only, MCP TypeScript SDK **v2** (`@modelcontextprotocol/server` ^2.4), Standard Schema (Zod ≥ 4.2), stdio and Streamable HTTP. Version 0.0.x: expect changes |
| `@rekog/mcp-nest`                                           | community (rekog-labs), 2.x                         | most downloads (2026-11); CommonJS; SDK v2 packages; stdio through a Nest microservice strategy. The Nest docs have a migration page from it to `@nestjs/mcp`             |
| `@nest-mcp/server`, `@nestjs-mcp/server`, `nestjs-mcp`, ... | small community packages                            | older SDK v1, older Nest peers, or low activity                                                                                                                           |

The repo's MCP server uses `@modelcontextprotocol/sdk` 1.x and `zod` 4.1. `@nestjs/mcp`
needs the SDK v2 packages and Zod 4.2 or later.

## `@nestjs/mcp`: module, tools, stdio

```ts
// app module
@Module({
  imports: [
    McpModule.forRoot({
      name: 'storywarden',
      version: '1.0.0',
      instructions: '...',
      path: false, // no HTTP endpoint: this server is stdio only
      include: [CombatModule] // optional: only search these modules for tools
    }),
    CombatModule
  ]
})
export class McpServerModule {}

// libs/combat/src/presenters/mcp/combat.tools.ts
@Injectable()
export class CombatTools {
  constructor(private readonly combat: CombatService) {}

  @Tool({
    name: 'start_encounter',
    description: 'Start an encounter with the given combatants',
    inputSchema: z.object({ combatantIds: z.array(z.string()).describe('Combatant ids') }),
    outputSchema: z.object({ encounterId: z.string() }),
    annotations: { readOnlyHint: false }
  })
  async startEncounter({ combatantIds }: { combatantIds: string[] }) {
    // A second parameter, `ctx: McpContext`, carries the call context when a tool needs it.
    return this.combat.startEncounter(combatantIds);
  }
}

// apps/mcp-server/src/main.ts
const app = await NestFactory.createApplicationContext(McpServerModule, {
  logger: new McpStdioLogger() // every level to stderr; stdout carries the protocol
});
await app.get(McpStdioServer).listen(); // resolves when the client closes stdin
await app.close();
```

- At startup the module scans every provider (or only the `include` modules) for `@Tool`,
  `@Resource`, `@ResourceTemplate` and `@Prompt`, converts each schema to JSON Schema once, and
  fails fast on duplicate names, invalid names (1 to 128 characters of `A-Za-z0-9_-.`),
  request-scoped providers, and `scopes` without `auth`.
- The SDK validates arguments against `inputSchema` before the method runs; invalid calls
  never reach it.
- Guards, interceptors, pipes and exception filters run around every call, as around a route
  handler. HTTP-only enhancers should check `context.getType()`.
- `McpContext` gives `kind`, `name`, `authInfo`, `transport` (`'http' | 'stdio'`), `signal`,
  `reportProgress()` and `server`. Over stdio there is no OAuth and no request object;
  credentials come from the environment.
- `McpModule.forRoot` options also include `filter` (per-connection visibility),
  `stdio: { legacy: 'serve' | 'reject' }` (whether to serve clients that open with the 2025
  handshake; default `'serve'`) and `forRootAsync` for options from providers.

## `@nestjs/mcp`: results, errors, testing

| The method returns                    | The client gets                                        |
| ------------------------------------- | ------------------------------------------------------ |
| a string                              | one text block                                         |
| another value, with an `outputSchema` | `structuredContent` (validated) plus a JSON text block |
| another value, without one            | a JSON text block                                      |
| a `CallToolResult`                    | passed through unchanged                               |

- An `HttpException` (`NotFoundException`, `BadRequestException`, ...) becomes an `isError: true`
  result with its message. Any other error becomes "Internal server error" and is logged, so
  this repo's domain errors ("Character not found: nope") would no longer reach the GM verbatim.
- `tools/list` follows the module structure: root providers first, then imported modules, then
  the `providers` order, then method order. It is deterministic but implied, while this repo
  pins an explicit order (`TOOL_PROVIDERS`, pinned by `tool-providers.spec.ts`). Registration happens once, by scanning at module
  init; imperative registration (`McpRegistry.register()`) is an open pull request.
- Tests: `connectMcpClient(moduleRef, { token? })` from `@nestjs/mcp/testing` connects an
  in-memory `@modelcontextprotocol/client` that goes through the whole pipeline.

## If the repo switches to `@nestjs/mcp`

The regression guards decide whether a switch is safe: the MCP stdio test with its `tools/list`
snapshot (byte for byte), and the tool-order spec
(`libs/play/src/application/tool-server/tool-providers.spec.ts`: 57 tools in registration order,
56 without a turn context, and `libs/play/src/presenters/mcp/host-tool-registries.spec.ts`: play's
30 host tools before them). Before switching libraries, check:

- the order in which tools are listed (discovery order versus the registry's `TOOL_PROVIDERS`
  order);
- the JSON Schema each library produces from the same Zod schema;
- the protocol revision and handshake the target MCP clients use (the `stdio.legacy` option), and
  that SDK v2 supports them;
- that the name `@Tool` does not clash with the repo's own `@Tool` decorator in
  `libs/core/src/mcp/tool.decorator.ts` (a legacy method decorator; see `toolchain.md`).
