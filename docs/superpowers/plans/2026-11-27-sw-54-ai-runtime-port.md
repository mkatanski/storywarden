# SW-54 AI Runtime Port Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Codex-only GM runtime with a provider-neutral `AgentRuntime` port in `src/infra/ai/`, keep Codex as its only adapter, move the GM agent into `use-cases/live-session/gm/`, and drive every test through one scripted runtime.

**Architecture:** The port (`AgentRuntime`: `openSession` + `generate`) lives in `src/infra/ai/runtime.ts` with its own tool type, so `infra/` stays dependent only on `shared/`. Agents build instructions and inputs and live with their use cases. The live session hands each session both in-process tools and a stdio MCP launch, and Codex keeps using the MCP process. Old test seams stay as transitional options until every test has moved to `tests/support/scripted-agent-runtime.ts`, then a final task removes them.

**Tech Stack:** TypeScript (ESM, `#` import aliases), zod 4.3, `@openai/codex-sdk` 0.172, `@modelcontextprotocol/sdk` 1.32, vitest, ESLint strictTypeChecked with boundary rules in `eslint/boundaries.mjs`.

**Spec:** `docs/superpowers/specs/2026-11-27-sw-54-ai-runtime-port-design.md`

## Global Constraints

- No commit trailers or attribution of any kind in commits or the PR.
- No `any`, no `eslint-disable`, no per-file rule overrides. `index.ts` files only re-export.
- In `src/`: at most 150 lines per function and 400 per file, not counting blank lines and comments.
- Imports inside one top-level folder of `src/` are relative. Everything else uses `#` aliases, and tests import source only through aliases.
- `infra/` may import only `shared/` (and npm packages).
- Env variable names, values, defaults and error texts stay exactly as today: `CODEX_DM_PROVIDER` (`codex_subscription` | `openai_api`, default `codex_subscription`), `OPENAI_API_KEY` (error `OPENAI_API_KEY is required when CODEX_DM_PROVIDER=openai_api`), `OPENAI_MODEL` (default `gpt-6.2-sol`), `OPENAI_REASONING_EFFORT` (default `medium`), `CODEX_DM_DATA_DIR` (default `.codex-dm-data`).
- The MCP server name stays `codex_dm`. `tests/mcp/__snapshots__/tools-list.json` must not change.
- Tool error texts stay byte-identical: `Input validation error: Invalid arguments for tool <name>: <detail>` and `Output validation error: Invalid structured content for tool <name>: <detail>`.
- Every commit passes `npm run lint`, `npm run check` and `npm test`. Run the full CI set (`npm run format:check`, `npm run lint`, `npm run check`, `npm test`, `npm run module:check`) at the end of each task. The shell is zsh: wrap loops in `bash -c`.
- Search the repo with `git grep` or inside `src`/`tests`. `grep -r .` from the root is blocked by a hook.

## Review Focus

1. **Empty model reply.** A Codex run with an empty final response must still fail the turn with `GM run completed without a text response` (or the lifecycle variant), and the turn must be marked failed. This is pinned in Task 6.
2. **A tool that fails inside a scripted run.** The error must reach the turn and mark it failed, exactly as a failing `runNarration` did. This is pinned in Task 5 and relied on in Task 8.
3. **Policy activated between turns.** The next GM input must carry the new policy summary, because resources reload per turn. This is pinned in Task 8 (`campaign-and-policy` keeps its version test through `parseGmInput`).
4. **Unsafe ids in runtime paths.** `campaignId` or `sessionId` like `../escape` must throw `… must be a single safe path segment` before any file is written. This is pinned in Task 6.
5. **A Codex draft reply that is not valid JSON or misses a field.** `generate` must reject, and the studio must not promote anything. This is pinned in Tasks 3 and 6.

---

### Task 1: Tool definitions without the MCP SDK

**Files:**
- Create: `src/tools/parse-error-message.ts`
- Modify: `src/tools/define-tool.ts` (drop the `@modelcontextprotocol/sdk/server/zod-compat.js` import; rewrite the comment on `defineTool` so it describes the in-process contract)
- Modify: `src/mcp/server.ts` (remove the four schema re-exports at lines 7–12)
- Modify: `tests/mcp/server.test.ts`, `tests/mcp/server-stdio.test.ts` (import the schemas from `#tools/resolution.js` and `#tools/runtime-state.js`)
- Modify: comments that describe tools in terms of MCP in `src/tools/context.ts:99`, `src/tools/schemas.ts:7,56`, `src/composition/session-runtime.ts:105` (word them as "every caller of the registry", keeping the facts)
- Test: `tests/tools/parse-error-message.test.ts`

**Interfaces:**
- Produces: `formatParseError(error: unknown): string` in `src/tools/parse-error-message.ts`.

- [ ] **Step 1: Write the failing test.** `formatParseError` must reproduce `getParseErrorMessage` from `@modelcontextprotocol/sdk/server/zod-compat.js`. The test imports both and compares them, so the pin holds even if someone edits the helper later:

```ts
it.each([
  ['nested path', z.object({ a: z.object({ b: z.string() }) }), { a: { b: 1 } }],
  ['array index', z.object({ list: z.array(z.number()) }), { list: [1, 'x'] }],
  ['root issue', z.string(), 5],
  ['several issues', z.object({ x: z.string(), y: z.number() }), {}]
])('formats a %s like the MCP SDK', (_name, schema, value) => {
  const result = schema.safeParse(value);
  expect(result.success).toBe(false);
  expect(formatParseError(result.error)).toBe(getParseErrorMessage(result.error));
});
```

Also assert the non-zod fallbacks: `formatParseError(new Error('boom'))` is `'boom'`, and `formatParseError('plain')` is `'plain'`.

- [ ] **Step 2: Run it and watch it fail.** Run `npx vitest run tests/tools/parse-error-message.test.ts`. Expected: FAIL, because the module does not exist.
- [ ] **Step 3: Implement `formatParseError`.** Follow the MCP SDK's `getParseErrorMessage` and its `getDotPath` (in `node_modules/@modelcontextprotocol/sdk/dist/esm/server/zod-compat.js`): one line per issue, `message` or `message at <dot path>`, joined with `\n`. Then switch `define-tool.ts` to it.
- [ ] **Step 4: Remove the re-exports and reword the comments.** Remove the schema re-exports from `src/mcp/server.ts`, repoint the two tests, and reword the MCP-flavoured comments.
- [ ] **Step 5: Verify.** Run `npx vitest run tests/tools tests/mcp`. Expected: PASS, with the `tools-list` snapshot unchanged (`git diff --exit-code tests/mcp/__snapshots__`). Then run `git grep -n "modelcontextprotocol" -- src/tools`. Expected: no output.
- [ ] **Step 6: Run the CI set and commit.** Commit message: `refactor: tool definitions format parse errors without the MCP SDK (SW-54)`.

---

### Task 2: AI config union with a Codex variant

**Files:**
- Create: `src/infra/ai/config.ts`
- Create: `src/infra/ai/adapters/codex/config.ts`
- Move: `src/gm/adapters/codex/codex-sdk.ts` → `src/infra/ai/adapters/codex/codex-client.ts` (use `git mv`)
- Modify: `src/infra/config/types.ts`, `src/infra/config/env.ts`
- Modify: the callers of the moved client and of `AppConfig`: `src/gm/adapters/codex/codex-gm.ts`, `src/use-cases/studio.ts`, `src/use-cases/bootstrap.ts` (`model: config.ai.model`), `src/use-cases/live-session/types.ts` (the `createGmRuntime` signature takes `CodexAiConfig`)
- Move/Modify tests: `tests/infra/config/env.test.ts` (reshape the assertions to `config.ai`); `tests/gm/adapters/codex/codex-sdk.test.ts` → `tests/infra/ai/adapters/codex/codex-client.test.ts`; `tests/gm/adapters/codex/codex-gm.test.ts` (the `subscriptionConfig` literal becomes a `CodexAiConfig`)

**Interfaces:**
- Produces, in `src/infra/ai/adapters/codex/config.ts`:
  - `codexReasoningEffortSchema` (moved from `infra/config/types.ts`, same eight values and the same comment);
  - `type CodexReasoningEffort`;
  - `codexAiConfigSchema`, a zod object `{ provider: z.literal('codex'), auth: z.discriminatedUnion('kind', [{ kind: 'subscription' }, { kind: 'api_key', apiKey: string min 1 }]), model: string min 1, reasoningEffort: codexReasoningEffortSchema }`;
  - `type CodexAiConfig`;
  - `CODEX_PROVIDER_ENV_VALUES = ['codex_subscription', 'openai_api'] as const`;
  - `codexConfigFromEnv(env: EnvInput): CodexAiConfig`.
- Produces, in `src/infra/ai/config.ts`:
  - `type AiConfig = CodexAiConfig` (a union with one member; the comment says "add a provider's config type here");
  - `aiConfigSchema`;
  - `loadAiConfig(env: EnvInput): AiConfig`. It reads `CODEX_DM_PROVIDER` (default `codex_subscription`), finds the adapter that owns the value, and throws the same zod enum error as today for an unknown value.
- `EnvInput` moves to `src/infra/config/env-input.ts` and is re-exported from `env.ts`, so `infra/ai` and `infra/config` share it without a cycle.
- Produces, in `src/infra/config/types.ts`: `AppConfig = { dataDir: string; ai: AiConfig }`. `loadConfig(env)` returns it.
- Produces, in `codex-client.ts`: `createCodexClient(config: CodexAiConfig, overridesOrFactory?, maybeFactory?)`, `buildCodexClientOptions(config: CodexAiConfig, overrides?)` (passes `apiKey` only for `auth.kind === 'api_key'`) and `buildCodexThreadOptions(config: CodexAiConfig, options?)` (`model: config.model`, `modelReasoningEffort: config.reasoningEffort`). Behaviour is otherwise unchanged.

- [ ] **Step 1: Write the failing tests.**
  - In `env.test.ts`, keep every existing case with these changes:
    - `loadConfig({})` yields `config.ai` equal to `{ provider: 'codex', auth: { kind: 'subscription' }, model: 'gpt-6.2-sol', reasoningEffort: 'medium' }`, and `config.dataDir === '.codex-dm-data'`.
    - The `openai_api` case yields `config.ai.auth` equal to `{ kind: 'api_key', apiKey: 'test-key' }`.
    - The missing-key error text is unchanged.
    - An unknown `CODEX_DM_PROVIDER` throws.
    - An `OPENAI_API_KEY` set in subscription mode is ignored (`auth.kind === 'subscription'`).
  - Port `codex-sdk.test.ts` to the new config shape, keeping its type-level test that `CodexReasoningEffort` matches the SDK's `ModelReasoningEffort`.
- [ ] **Step 2: Run them and watch them fail.** Run `npx vitest run tests/infra`. Expected: FAIL on the new shape.
- [ ] **Step 3: Implement the config modules, move the client and update the callers.** Use `git mv` for the client, then update its callers. The temporary `src/gm/adapters/codex/codex-gm.ts` imports the client through `#infra/ai/adapters/codex/codex-client.js`.
- [ ] **Step 4: Verify.** Run `npx vitest run tests/infra tests/gm tests/e2e tests/mcp`. Expected: PASS.
- [ ] **Step 5: Run the CI set and commit.** Commit message: `refactor: provider-neutral AI config with a Codex variant (SW-54)`.

---

### Task 3: The port and the Codex adapter

**Files:**
- Create: `src/infra/ai/runtime.ts` (the port types only)
- Create: `src/infra/ai/adapters/codex/codex-runtime.ts` (`createCodexAgentRuntime`)
- Create: `src/infra/ai/adapters/codex/preamble.ts` (`CODEX_PREAMBLE`)
- Create: `src/infra/ai/adapters/codex/output-schema.ts` (`toCodexOutputSchema`)
- Create: `src/infra/ai/create-agent-runtime.ts`
- Test: `tests/infra/ai/adapters/codex/codex-runtime.test.ts`, `tests/infra/ai/create-agent-runtime.test.ts`

**Interfaces:**
- Produces, in `runtime.ts`: `AgentTool`, `McpStdioServer`, `AgentToolAccess`, `AgentSessionSpec`, `AgentSession`, `StructuredRequest<S extends z.ZodType>` and `AgentRuntime`, exactly as sketched in the spec under "The port". The doc comments carry the semantics from the spec: no history crosses the port, `run` returns the text as is, and `generate` validates.
- Produces: `type CreateCodexClient = (config: CodexAiConfig, overrides?: Partial<CodexOptions>) => { startThread(options?: Partial<ThreadOptions>): { run(input: string, turnOptions?: TurnOptions): Promise<{ finalResponse: string }> } }`. This is the test seam. `tests/support/scripted-codex.ts` keeps satisfying it.
- Produces: `createCodexAgentRuntime(config: CodexAiConfig, createClient: CreateCodexClient = createCodexClient): AgentRuntime`.
  - Creating the runtime creates no client.
  - `openSession` creates its client immediately. `tests/mcp/server-stdio.test.ts` reads the MCP launch from that call.
  - `openSession` starts the thread lazily, on the first `run`.
  - `generate` creates its own client per call.
- Produces: `createAgentRuntime(config: AiConfig): AgentRuntime`, a `switch (config.provider)` with an exhaustiveness check.
- Produces: `CODEX_PREAMBLE`, this exact text joined with `\n`:
  - `You are not acting as a coding assistant in this runtime.`
  - `Do not inspect files, run shell commands, or modify the workspace.`
  - `Prefer the available MCP tools over any local command.`
  - `This workspace exists only to run this session.`
- Produces: `toCodexOutputSchema(schema: z.ZodType): Record<string, unknown>`, which is `z.toJSONSchema(schema)` without the `$schema` key.

- [ ] **Step 1: Write the failing tests** in `codex-runtime.test.ts`. Use a `vi.fn` client factory, as `tests/gm/adapters/codex/codex-gm.test.ts` does today.
  - `opens a session with the preamble, the instructions and the MCP server in the client config`:
    - `createClient` is called with the config and `{ config: { developer_instructions: CODEX_PREAMBLE + '\n\n' + 'GM rules', mcp_servers: { codex_dm: { command, args } } } }`, where `command` and `args` come from `spec.toolAccess.mcpStdio`.
  - `starts one thread lazily with today's thread options and reuses it`:
    - Two `run` calls lead to one `startThread`, called with `networkAccessEnabled: false`, `sandboxMode: 'read-only'`, `skipGitRepoCheck: true` and `workingDirectory: path.join(workDir, 'codex')`.
    - Each run's input reaches `thread.run` unchanged.
  - `writes AGENTS.md with the same text as the developer instructions`:
    - `<workDir>/codex/AGENTS.md` is `CODEX_PREAMBLE + '\n\n' + instructions + '\n'` after the first run.
  - `returns the final response as is, including an empty one`.
  - `throws when the session has no stdio MCP server`:
    - `openSession` with `toolAccess: { tools: [] }` throws `Codex reaches tools only through an MCP server; toolAccess.mcpStdio is required`.
  - `generates structured output with the schema as JSON Schema`:
    - With `z.object({ title: z.string().min(1), synopsis: z.string().min(1) })`, `thread.run` gets `turnOptions.outputSchema` deep-equal to `{ type: 'object', properties: { synopsis: { type: 'string', minLength: 1 }, title: { type: 'string', minLength: 1 } }, required: ['title', 'synopsis'], additionalProperties: false }`.
    - The thread starts in `process.cwd()` with network off and a read-only sandbox.
    - The parsed value is returned.
  - `prepends instructions to the input for generate`: `instructions: 'A'` and `input: 'B'` send `A\n\nB`.
  - `rejects a generated reply that is not JSON or does not match the schema`: two cases, both `rejects.toThrow()`.
  - `describes provider and model`: `runtime.description` equals `{ provider: 'codex', model: 'gpt-6.2-sol' }`.
  - In `create-agent-runtime.test.ts`: `createAgentRuntime(loadAiConfig({})).description.provider === 'codex'`.
- [ ] **Step 2: Run them and watch them fail.** Run `npx vitest run tests/infra/ai`. Expected: FAIL, because the modules do not exist.
- [ ] **Step 3: Implement the port types, the preamble, the output-schema helper, `createCodexAgentRuntime` and `createAgentRuntime`.** Ensure the workspace on every run: `mkdir -p <workDir>/codex`, then write `AGENTS.md`, as `ensureWorkspace` does today.
- [ ] **Step 4: Verify.** Run `npx vitest run tests/infra/ai`. Expected: PASS.
- [ ] **Step 5: Run the CI set and commit.** Commit message: `feat: AgentRuntime port and Codex adapter (SW-54)`.

---

### Task 4: MCP server process helpers in composition

**Files:**
- Create: `src/composition/mcp-server-process/launch.ts`
- Create: `src/composition/mcp-server-process/turn-context-file.ts`
- Create: `src/composition/mcp-server-process.ts`, a re-export module that keeps one import path (it is not an `index.ts`, so it may be a plain module)
- Modify: `src/composition/persistent-tool-registry.ts` (move `readTurnContextMetadata` out; import it), `src/entrypoints/mcp-server.ts` (use `parseMcpServerArgs`; delete `parseArgs`), `src/mcp/server.ts` (take the options type from composition)
- Test: `tests/composition/mcp-server-process.test.ts`

**Interfaces:**
- Produces, all from `#composition/mcp-server-process.js`:
  - `type McpServerProcessOptions = { campaignId: string; dataFile: string; systemsRoot: string; systemId: string; systemVersion: string; sessionId: string; turnContextFile?: string }`. This is today's `McpServerOptions`, moved; `mcp/server.ts` uses it as `McpServerOptions`.
  - `MCP_SERVER_NAME = 'codex_dm'`.
  - `buildMcpServerLaunch(options: Omit<McpServerProcessOptions, 'systemsRoot'> & { systemsRoot?: string }): McpStdioServer`:
    - name: `MCP_SERVER_NAME`;
    - command: `process.execPath`;
    - args: `['--import', <tsx loader>, <src/entrypoints/mcp-server.ts>, '--stdio', '--campaign-id', …, '--data-file', …, '--systems-root', …, '--system-id', …, '--system-version', …, '--session-id', …, '--turn-context-file', …]`, in today's order (`src/gm/adapters/codex/codex-gm.ts:103-134`);
    - `systemsRoot` defaults to `DEFAULT_SYSTEMS_ROOT`, and the entrypoint path comes from `new URL('../../entrypoints/mcp-server.ts', import.meta.url)`.
  - `parseMcpServerArgs(argv: string[]): McpServerProcessOptions`, today's `parseArgs` with the same errors.
  - `writeTurnContext(file: string, metadata: { turnId: string; policyVersionId: number } | null): Promise<void>`. It writes `JSON.stringify(metadata ?? {})`, today's exact bytes, and creates the parent directory.
  - `readTurnContextMetadata(file?: string)`, moved unchanged.

- [ ] **Step 1: Write the failing tests.**
  - `parses back the arguments the launch builder writes`: `parseMcpServerArgs(launch.args.slice(3))` equals the input options. `slice(3)` drops `--import`, the loader and the entry path.
  - `launches the real entrypoint through tsx`: `command === process.execPath`, `args[2]` ends with `src/entrypoints/mcp-server.ts`, and `name === 'codex_dm'`.
  - `writes and reads turn metadata`: a write of `{ turnId: 't', policyVersionId: 2 }` reads back the same; a write of `null` gives the file content `{}`, which reads back `undefined`.
  - `rejects a flag without a value`: `parseMcpServerArgs(['--campaign-id'])` throws `Missing value for argument: --campaign-id`. No test covers `parseArgs` today.
- [ ] **Step 2: Run them and watch them fail.** Run `npx vitest run tests/composition/mcp-server-process.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement and rewire.** Implement the helpers and rewire the entrypoint, `mcp/server.ts` and `persistent-tool-registry.ts`.
- [ ] **Step 4: Verify.** Run `npx vitest run tests/composition tests/mcp tests/e2e`. Expected: PASS.
- [ ] **Step 5: Run the CI set and commit.** Commit message: `refactor: MCP server launch and turn context helpers in composition (SW-54)`.

---

### Task 5: Scripted agent runtime for tests

**Files:**
- Create: `tests/support/scripted-agent-runtime.ts`
- Test: `tests/support/scripted-agent-runtime.test.ts`

**Interfaces:**
- Consumes: the port types from Task 3.
- Produces:

```ts
type ScriptedToolCall = { name: string; arguments: Record<string, unknown> };
type ScriptedRunContext = {
  input: string;
  spec: AgentSessionSpec;
  callTool(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>>;
};
type ScriptedRun =
  | { inputIncludes?: string[]; toolCalls?: ScriptedToolCall[]; reply: string }
  | ((run: ScriptedRunContext) => string | Promise<string>);
type ScriptedGenerateRequest = { instructions?: string; input: string };

function createScriptedAgentRuntime(options?: {
  respond?: (run: ScriptedRunContext) => string | Promise<string>;
  generate?: (request: ScriptedGenerateRequest) => unknown;
  model?: string;
}): {
  runtime: AgentRuntime;
  queueRuns(...runs: ScriptedRun[]): void;
  queueOutputs(...outputs: unknown[]): void;
  sessions: AgentSessionSpec[];
  inputs: string[];
  toolCalls: Array<ScriptedToolCall & { result: unknown }>;
  generateRequests: ScriptedGenerateRequest[];
  remainingRuns(): number;
};
```

- Behaviour:
  - **`run`** takes the oldest queued run, otherwise uses `respond`. If neither exists it throws `Unscripted agent run for input:\n<input>`.
  - **Object runs** check `inputIncludes`, throwing `Agent run input is missing [...]`, then execute `toolCalls` in order and return `reply`.
  - **`callTool`** finds the tool by name in `spec.toolAccess.tools` (throwing `Unknown tool: <name>`), invokes it, records the call and lets errors propagate.
  - **`generate`** takes the oldest queued output, otherwise uses `generate`, otherwise throws `Unscripted generate for input:\n<input>`. It returns `request.output.parse(value)`.
  - **`description`** is `{ provider: 'scripted', model: options.model ?? 'scripted-model' }`.

- [ ] **Step 1: Write the failing tests.** Use fake `AgentTool`s built inline (an `echo` tool and a `fail` tool that throws). Cases:
  - `replays queued runs and calls their tools in process`;
  - `answers with respond when nothing is queued`;
  - `fails loudly on an unscripted run`;
  - `fails when the input misses an expected fragment`;
  - `propagates a tool error out of run`;
  - `rejects a call to a tool the session does not have`;
  - `validates generated output with the request schema`;
  - `records sessions, inputs, tool calls and generate requests`.
- [ ] **Step 2: Run them and watch them fail.** Run `npx vitest run tests/support/scripted-agent-runtime.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `createScriptedAgentRuntime`.**
- [ ] **Step 4: Verify.** Run `npx vitest run tests/support`. Expected: PASS.
- [ ] **Step 5: Run the CI set and commit.** Commit message: `test: scripted agent runtime (SW-54)`.

---

### Task 6: Move the GM agent and switch production to the port

This task removes `src/gm/`. It keeps `runNarration`, `runLifecycleNarration` and `generateDraft` as transitional options, so that only the three tests that used `createGmRuntime` move now.

**Files:**
- Move (`git mv`) from `src/gm/` to `src/use-cases/live-session/gm/`:
  - `instructions.ts`
  - `types.ts`
  - `context/context-packet.ts` → `context-packet.ts`
  - `prompts/prompt-resolver.ts` → `prompt-resolver.ts`
- Create: `src/use-cases/live-session/gm/gm-input.ts` (`buildGmTurnInput`, `buildGmLifecycleInput`, moved from `codex-gm.ts`)
- Create: `src/use-cases/live-session/gm/gm-session.ts`
- Create: `src/use-cases/live-session/gm/paths.ts`
- Create: `src/use-cases/studio/draft-agent.ts`
- Delete: `src/gm/adapters/codex/codex-gm.ts`, then the empty `src/gm/`
- Modify:
  - `src/use-cases/live-session/{gm-runtime,narration,narration-context,runtime-resources,session-lifecycle,gm-turn,types,session-setup}.ts`
  - `src/use-cases/{studio,bootstrap,storywarden}.ts`
  - `src/use-cases/storywarden/{types,session-opening}.ts`
- Modify: `eslint/boundaries.mjs` (remove the `gm` layer and `'gm'` from the `use-cases` list), `package.json` (remove `#gm/*`), `docs/architecture/invariants.md` (the layer table)
- Move tests:
  - `tests/gm/context/context-packet.test.ts` → `tests/use-cases/live-session/gm/context-packet.test.ts`
  - `tests/gm/prompts/prompt-resolver.test.ts` → `tests/use-cases/live-session/gm/prompt-resolver.test.ts`
- Delete: `tests/gm/adapters/codex/codex-gm.test.ts`. Its prompt assertions go to `gm-input.test.ts`, its path-safety case to `paths.test.ts`, and its persistent-registry escape case to `tests/composition/persistent-tool-registry/campaign-pin.test.ts`.
- Create tests: `tests/use-cases/live-session/gm/{gm-input,gm-session,paths}.test.ts`, `tests/use-cases/studio/draft-agent.test.ts`
- Modify tests:
  - `tests/e2e/golden-session.test.ts`, `tests/mcp/server-stdio.test.ts`: `agentRuntime: createCodexAgentRuntime(config.ai, …)` replaces `createGmRuntime`.
  - `tests/support/scripted-codex.ts`: the type becomes `CreateCodexClient` from Task 3, and the launch is read from `overrides.config.mcp_servers.codex_dm`, as today.
  - `tests/support/mcp-stdio.ts` if its launch parser needs the new shape.

**Interfaces:**
- Consumes: `AgentRuntime` and `AgentToolAccess` (Task 3), `buildMcpServerLaunch` and `writeTurnContext` (Task 4), `createAgentRuntime` and `loadConfig` (Tasks 2–3).
- Produces:
  - **`paths.ts`:** `gmSessionPaths(dataDir: string, campaignId: string, sessionId: string): { workDir: string; turnContextFile: string }`. `workDir` is `<dataDir>/runtime/<campaignId>/<sessionId>` and `turnContextFile` is `<workDir>/turn-context.json`. Both ids are checked with `assertSafePathSegment`.
  - **`instructions.ts`:** `buildGmContract()` without the two sentences "You are not acting as a coding assistant in this runtime." and "Do not inspect files, run shell commands, or modify the workspace." Also `GM_SESSION_INSTRUCTIONS = buildGmContract() + '\n\nRespond to the player in immersive plain text.'`.
  - **`gm-input.ts`:** `buildGmTurnInput(input: string, context: GmRunContext): string` and `buildGmLifecycleInput(input: string, context: GmLifecycleContext): string`. Today's text, except that the line `Use MCP tools before stating any durable state change or rule outcome.` becomes `Use tools before stating any durable state change or rule outcome.`
  - **`gm-session.ts`:** `createGmSession(deps: { runtime: AgentRuntime; toolAccess: AgentToolAccess; workDir: string; turnContextFile: string }): { runTurn(input: string, context: GmRunContext): Promise<string>; runLifecycle(input: string, context: GmLifecycleContext): Promise<string> }`.
    - It opens one `AgentSession` with `instructions: GM_SESSION_INSTRUCTIONS`.
    - Before each run it calls `writeTurnContext`: `{ turnId, policyVersionId }` for a turn, `null` for a lifecycle run.
    - It throws `GM run completed without a text response` or `GM lifecycle run completed without a text response` when the trimmed reply is empty.
  - **`draft-agent.ts`:** `campaignDraftSchema = z.object({ title: z.string().min(1), synopsis: z.string().min(1) })`, `buildStudioPrompt` (moved verbatim) and `createDraftGenerator(runtime: AgentRuntime): (input: { theme: string; playMode: PlayMode }) => Promise<{ slug: string; title: string; synopsis: string }>`. The generator keeps `slugifyTitle` and the `Campaign studio did not return a draft` check on blank trimmed fields.
  - **`LiveSessionOptions`:** `createGmRuntime` is removed and `agentRuntime?: AgentRuntime` is added. `runNarration`, `runLifecycleNarration` and `generateDraft` stay, marked `/** @deprecated Transitional: removed in SW-54 Task 10. */`.
  - **`StorywardenOptions`:** `'createGmRuntime'` is replaced by `'agentRuntime'`.
  - **`setUpLiveSession`** resolves `agentRuntime = options.agentRuntime ?? createAgentRuntime(config.ai)` once. It passes the runtime to `createLocalStudio`, and builds `gmToolAccess = { tools: registry.tools, mcpStdio: buildMcpServerLaunch({ campaignId, dataFile, systemId, systemVersion, sessionId, turnContextFile }) }`. Both the runtime and `gmToolAccess` are returned in the setup.
  - **`openStorywarden`** creates one runtime per facade (`options.agentRuntime ?? createAgentRuntime(loadConfig(env).ai)`) and passes it in `createLiveSession` options.
  - **`createLocalStudio(env, options)`** gains `agentRuntime?: AgentRuntime`. Its default draft generator is `createDraftGenerator(options.agentRuntime ?? createAgentRuntime(config.ai))`.
  - **`LiveSession.model`** is `agentRuntime.description.model`.
  - **`createNarrationRunners`** in `gm-runtime.ts` keeps its injected-callback logic. Its fallback becomes `createGmSession({ runtime, toolAccess: gmToolAccess, ...gmSessionPaths(...) })`, created only when a callback is missing, as today.

- [ ] **Step 1: Write the failing tests.**
  - **`gm-input.test.ts`.** Port the prompt assertions of `codex-gm.test.ts` (the `baseContext` and `baseLifecycleContext` fixtures move with them) and assert on the built strings:
    - the turn input contains `Player input:\nI step onto the bridge.`, `update_scene_state`, `Session play mode: solo`, `"title": "Collapsed Bridge"`, the prompt fragments, `Runtime engine policy:` and `Use tools before stating`;
    - neither input contains `MCP`, `coding assistant` or `shell`;
    - the lifecycle input contains `Lifecycle kind: session_opening`, `Opening kind: resume` and `Lifecycle request:`, and not `Player input:`.
  - **`gm-session.test.ts`**, with the scripted runtime:
    - `opens one session with the GM instructions and the given tool access`: `sessions[0].instructions === GM_SESSION_INSTRUCTIONS`, `toolAccess` is passed through, and two runs open one session.
    - `writes the turn context before a turn and clears it before a lifecycle run`: the file holds `{"turnId":"turn-1","policyVersionId":2}` during the turn (read inside a function run) and `{}` during a lifecycle run.
    - `fails a turn with an empty reply` and `fails a lifecycle run with an empty reply`, with the exact messages.
  - **`paths.test.ts`:** the paths for safe ids, and `../escape` as a session id or campaign id throws `/must be a single safe path segment/`.
  - **`draft-agent.test.ts`**, with the scripted runtime:
    - `generates a draft through the runtime with the studio prompt`: the queued output `{ title: 'The Bell of Tides', synopsis: '…' }` gives slug `the-bell-of-tides`, and the request input contains `Theme: ruins` and `Match the requested play mode: kids`.
    - `rejects a blank title`: a queued `{ title: '  ', synopsis: 'x' }` rejects with `Campaign studio did not return a draft`.
    - `sends today's schema to Codex`: `toCodexOutputSchema(campaignDraftSchema)` deep-equals the literal in `src/use-cases/studio.ts:34-42`. Use `toEqual`, because key order does not matter.
  - **`golden-session` and `server-stdio`** keep passing unchanged apart from setup. The golden script's `promptIncludes` still match, because they quote player input and packet text.
- [ ] **Step 2: Run them and watch them fail.** Run `npx vitest run tests/use-cases/live-session/gm tests/use-cases/studio`. Expected: FAIL.
- [ ] **Step 3: Move the files, implement the new modules and rewire production code** as listed under Interfaces.
- [ ] **Step 4: Delete `src/gm/` and update the boundaries, the alias and `invariants.md`.**
- [ ] **Step 5: Verify.**
  - Run `npm test`. Expected: PASS, with the `tools-list` snapshot unchanged.
  - Run `git grep -n "#gm/\|src/gm/" -- src tests eslint package.json`. Expected: no output.
  - Run `git grep -n "MCP" -- src/use-cases`. Expected: only `buildMcpServerLaunch` wiring in `session-setup.ts`.
- [ ] **Step 6: Run the CI set and commit.** Commit message: `refactor: GM agent in use-cases on the AgentRuntime port; remove src/gm (SW-54)`.

---

### Task 7: GM input parser for tests

**Files:**
- Create: `tests/support/gm-input.ts`
- Test: `tests/support/gm-input.test.ts`

**Interfaces:**
- Consumes: `buildGmTurnInput` and `buildGmLifecycleInput` (Task 6), used only in the round-trip test.
- Produces: `parseGmInput(input: string): ParsedGmInput`, where

```ts
type ParsedGmInput = {
  kind: 'turn' | 'lifecycle';
  request: string;                 // text after "Player input:\n" or "Lifecycle request:\n"
  lifecycleKind?: 'session_opening' | 'session_wrap_up';
  openingKind?: 'new_session' | 'resume';
  playMode: string;
  locale?: string;
  enginePolicy: Record<string, unknown>;
  policySummary: Record<string, unknown> & { version: number };
  packet: ParsedContextPacket;     // a z.looseObject over the fields tests read
};
```

- `ParsedContextPacket` validates these fields with a zod `looseObject`: `recap: string`, `recentDialogue: string[]`, `scene`, `cadence`, `narrative` and `party` (each a looseObject or an array of looseObjects), `enginePolicy` and `policySummary`. No casts.
- Sections are cut at the fixed headings that `instructions.ts` and `gm-input.ts` render. Blank lines never occur inside `JSON.stringify(…, null, 2)` output, so a section ends at the next `\n\n`.

- [ ] **Step 1: Write the failing test.** `round-trips a turn input and a lifecycle input`: build both from the `gm-input.test.ts` fixtures and assert the parsed fields equal the context's fields. Also `throws on a string that is not a GM input`.
- [ ] **Step 2: Run it and watch it fail.** Expected: FAIL.
- [ ] **Step 3: Implement the parser.** Then verify with `npx vitest run tests/support`. Expected: PASS.
- [ ] **Step 4: Run the CI set and commit.** Commit message: `test: GM input parser for scripted runs (SW-54)`.

---

### Task 8: Move live-session tests to the scripted runtime (batch A)

Tasks 8 and 9 touch disjoint files and may run in parallel after Task 7.

**Files (tests only):**
- `tests/use-cases/live-session/lifecycle-and-turns.test.ts`
- `tests/use-cases/live-session/audit-and-explain-turn.test.ts`
- `tests/use-cases/live-session/campaign-and-policy.test.ts`
- `tests/use-cases/live-session/rules-resolution-cadence.test.ts`

**Interfaces:**
- Consumes: `createScriptedAgentRuntime` (Task 5), `parseGmInput` (Task 7), and the `agentRuntime` option (Task 6).

**Translation rules:**

| Today | After |
|---|---|
| `runNarration` / `runLifecycleNarration` callbacks | `agentRuntime: scripted.runtime`, with `respond` or queued function runs |
| `helpers.registry.execute(name, args)` | `callTool(name, args)` |
| `context.<field>` | `parseGmInput(input).<field>` |
| `context.turnId` | assert the turn id on the recorded events (`session.listEvents`) |
| `context.checkpointLabels` (never rendered into the model input) | assert with `listCheckpointLabels(storage eventLog, sessionId)` or the session's checkpoint API |
| `generateDraft: (input) => …` | `generate: (request) => ({ title, synopsis })`, or `queueOutputs`; derive values from `request.input` (`Theme: …`) where the test depended on the theme |
| A test writing the turn context file by hand | drop the manual write, since the GM session now writes it; keep the assertion on what the MCP process reads |

Lifecycle runs now see `null` turn metadata, as in production, instead of the fake `lifecycle:…` turn id the old adapter injected. Where a test asserted that fake id, assert no turn id instead and note it in the commit message.

- [ ] **Step 1: Translate one file and run it.** Run `npx vitest run <file>`. Expected: PASS with the same number of tests.
- [ ] **Step 2: Repeat for the other three files.**
- [ ] **Step 3: Check that no transitional option is left.** Run `git grep -n "runNarration\|runLifecycleNarration\|generateDraft\|helpers.registry" -- <the four files>`. Expected: no output.
- [ ] **Step 4: Run the CI set and commit.** Commit message: `test: live-session tests on the scripted agent runtime, batch A (SW-54)`.

---

### Task 9: Move the remaining tests to the scripted runtime (batch B)

**Files (tests only):**
- `tests/use-cases/live-session/character-commands.test.ts`
- `tests/use-cases/live-session/runtime-state.test.ts`
- `tests/use-cases/storywarden.test.ts`
- `tests/use-cases/local-studio.test.ts`
- `tests/apps/tui/controller/real-facade.test.ts`
- `tests/composition/persistent-tool-registry/{campaign-pin,reconciliation,turn-context-and-narrative}.test.ts`

**Interfaces:** the same as Task 8. Keep `generateCharacterSuggestion` where it is used: it stays until SW-57.

- [ ] **Step 1: Translate each file with Task 8's rules and run it.** Expected: PASS with the same number of tests.
- [ ] **Step 2: Check that no transitional option is left.** Run `git grep -n "runNarration\|runLifecycleNarration\|createGmRuntime\|helpers.registry" -- tests` and `git grep -n "generateDraft" -- tests ':!tests/domains'`. Expected: no output.
- [ ] **Step 3: Run the CI set and commit.** Commit message: `test: remaining tests on the scripted agent runtime, batch B (SW-54)`.

---

### Task 10: Remove the transitional options

**Files:**
- Delete: `src/use-cases/live-session/gm-runtime.ts`
- Modify:
  - `src/use-cases/live-session/{narration,gm-turn,session-lifecycle,types,session-setup}.ts`
  - `src/use-cases/studio.ts`
  - `src/use-cases/storywarden/{types,session-opening,onboarding}.ts`
- Test: `tests/use-cases/live-session/lifecycle-and-turns.test.ts` (add one case)

**Interfaces:**
- `LiveSessionOptions` loses `runNarration`, `runLifecycleNarration` and `generateDraft`. The types `NarrationRunner`, `LifecycleNarrationRunner` and `TurnHelpers` go away.
- `StorywardenOptions` becomes `Pick<LiveSessionOptions, 'advancementDerivedStateLookup' | 'agentRuntime' | 'generateCharacterSuggestion'>`.
- `createLocalStudio` options lose `generateDraft`. The domain `createStudioService({ generateDraft })` does not change.
- `GmTurnDeps.runNarration` and `SessionLifecycleDeps.runLifecycleNarration` are replaced by `gm: GmSession`, the return type of `createGmSession`. `registry` stays in `GmTurnDeps` only if something other than narration still uses it; otherwise remove it.

- [ ] **Step 1: Write the failing test.** `runs a turn with an in-process tool call that carries the turn id`:
  - Script a run that calls `register_narrative_ref` via `callTool`. Take the arguments from `tests/composition/persistent-tool-registry/turn-context-and-narrative.test.ts:203`.
  - After `runGmTurn`, the `narrative_ref_registered` event has the same `turnId` as the turn's `player_input` event.
  - Do not use `update_scene_state`, `resolve_check` or `search_rules`: they log without metadata (SW-42).
  - Run it. Expected: PASS already on Task 9's code. This test pins the behaviour across the removal.
- [ ] **Step 2: Remove the options, the types and `gm-runtime.ts`.** Wire `createGmSession` directly in `narration.ts`.
- [ ] **Step 3: Verify.**
  - Run `npm test`. Expected: PASS.
  - Run `git grep -n "runNarration\|runLifecycleNarration\|createGmRuntime\|TurnHelpers\|lifecycle:\${" -- src tests`. Expected: no output.
- [ ] **Step 4: Run the CI set and commit.** Commit message: `refactor: drop the transitional narration and draft options (SW-54)`.

---

### Task 11: Docs and the prompt diff

**Files:**
- Create: `docs/architecture/ai-adapters.md`
- Modify:
  - `AGENTS.md`: Key Paths (`src/gm/` → `src/infra/ai/` and `src/use-cases/live-session/gm/`), and every "inspect" list that names `tests/gm/...`.
  - `docs/architecture/overview.md`: the lines that name `src/gm/...`.
  - `docs/codex-runtime-notes.md`: file paths, where the preamble lives, the scripted runtime vs `scripted-codex`.
  - `docs/billing-and-auth.md`: paths and the `config.ai` shape; env names unchanged.
  - `docs/testing.md`: `tests/support/scripted-agent-runtime.ts`, `tests/support/gm-input.ts`, and the moved test paths.

**Content of `ai-adapters.md`:** the spec's "Layer rules and docs" list, one short section each:

1. Implement `AgentRuntime` in `src/infra/ai/adapters/<provider>/`.
2. Own the config schema and the env reader, and register the env value in `loadAiConfig`.
3. Add the union member to `AiConfig` and a `case` to `createAgentRuntime`.
4. Choose a tool path: in-process `toolAccess.tools`, or `toolAccess.mcpStdio`.
5. History: the port passes none. The GM input carries the recap and the recent dialogue.
6. Structured output: convert `request.output` to the provider's schema format, and validate the reply.
7. Testing: adapter unit tests with a fake client, as in `codex-runtime.test.ts`.
8. Mapping notes:
   - Claude Messages API: zod tools fit the SDK Tool Runner (`betaZodTool`, `client.beta.messages.toolRunner`), and structured output goes through `output_config.format`.
   - Claude Agent SDK: pass `mcpStdio` as an MCP server.

   Mark both as untested pointers.

- [ ] **Step 1: Write and update the docs.** Then run `git grep -n "src/gm\|tests/gm\|#gm/" -- '*.md' ':!docs/superpowers/'`. Expected: no output.
- [ ] **Step 2: Produce the prompt diff for the PR.** Write a throwaway script in the scratchpad that builds, from the `gm-input.test.ts` fixtures, the full text Codex receives today and after the change: `developer_instructions`, `AGENTS.md`, and one turn input. Use `git show main:src/gm/...` for the old builders. Save both versions and a unified diff to the scratchpad, for the PR description.
- [ ] **Step 3: Run the CI set and commit.** Commit message: `docs: AI runtime port, adapter guide and moved paths (SW-54)`.
- [ ] **Step 4: Hand back to the user.** The user runs one live Codex session by hand: opening, one turn with a tool call, wrap-up.
