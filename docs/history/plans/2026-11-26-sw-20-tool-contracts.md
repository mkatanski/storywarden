# SW-20 Tool Contracts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every deterministic tool is defined once in `src/tools/`, with name, description, zod input and output schemas, and handler together. The MCP server and the in-process registry both consume that one table.

**Architecture:** `defineTool` turns a typed spec into a type-erased `Tool` that owns input parsing, the handler call, and output validation. `createToolRegistry(ctx)` binds the table to a `ToolContext`, the services bag that `bootstrap.ts` and `persistent-tool-registry.ts` each build. During migration a bridge sends tools that are not yet migrated to the legacy `switch`, and the domain tasks move tools over one group at a time. The last task deletes the bridge and the legacy code.

**Tech Stack:** TypeScript (ESLint `strictTypeChecked`), zod 4 (`import * as z from 'zod'`), `@modelcontextprotocol/sdk` 1.32.2, vitest 3, better-sqlite3.

**Spec:** `docs/superpowers/specs/2026-11-26-sw-20-tool-contracts-design.md`. Read it before starting any task. The numbered "Intentional behavior changes" in the spec are referenced below as **IBC 1–11**.

## Global Constraints

- No `any`, no ESLint disable comments or per-file rule overrides, and no `as` casts on tool input or tool output. Use types, generics, or type guards instead.
- `index.ts` files contain only re-exports.
- Import zod as `import * as z from 'zod'` (never `zod/v4`).
- Schemas must convert to JSON Schema: no `z.bigint()`, no `z.date()`, no transforms inside output schemas. Input transforms must be idempotent, because the MCP SDK parses the input and `Tool.invoke` parses it again.
- The existing cases in `tests/mcp/server-stdio.test.ts` stay byte-for-byte unchanged. Only new cases are added.
- The `tools/list` snapshot from Task 1 changes only in the commit that makes the matching IBC change, and the diff shows only that change.
- Never push to `main`. Work on `feature/sw-20-define-each-mcp-tool-contract-once-with-zod-as`. Commit messages carry no `Co-Authored-By` or any other attribution trailer.
- A tool and its manual `server.registerTool(...)` call never coexist. The commit that adds a tool to `toolTable` deletes its manual registration in `src/mcp/server.ts`, because the SDK throws on duplicate names.
- Every commit passes `npm run format:check`, `npm run lint`, `npm run check`, `npm test`, `npm run module:check`.

## Review Focus

1. **Double parsing.** The SDK parses arguments, then `invoke` parses them again. A non-idempotent transform would silently change values. Pinned by the idempotence test in `tests/tools/tool-table.test.ts` (Task 3), which runs over every tool's fixture.
2. **Whitespace-only required strings** (`"   "` as `reasonCode` or an id) must be rejected before any service is called, now that schemas trim. Each domain task has one such test.
3. **Numeric `0` ids** must reach the service as `"0"` (IBC 4), not be rejected or dropped. Pinned in Task 8 (`promote_narrative_state`, `resolve_narrative_state.replacementStateId`) and Task 7 (`remove_effect`).
4. **Unavailable tools.** `record_narrative_influence` without a turn context must be absent from `registry.tools`, and in-process `execute` must answer `Unknown tool: record_narrative_influence`. Pinned in Task 2 (registry test) and Task 8 (persistent registry test).
5. **Handler output that breaks a strict output schema** (an extra key on a narrative row) must fail in process exactly as over MCP. Pinned in Task 2 (`defineTool` test).

---

## File Structure

| File | Responsibility |
|---|---|
| `src/tools/context.ts` | `ToolContext` and the narrow service interfaces (the `*Like` types moved from the adapters) |
| `src/tools/schemas.ts` | Shared input and output zod schemas (refs, ids, trimmed strings) |
| `src/tools/define-tool.ts` | `ToolSpec`, `Tool`, `defineTool` |
| `src/tools/registry.ts` | `RegisteredTool`, `ToolRegistry`, `createToolRegistry` |
| `src/tools/tool-table.ts` | `toolTable`, the assembled list of every domain's tools |
| `src/tools/support/scope.ts` | Campaign and module scope checks |
| `src/tools/support/runtime-events.ts` | Runtime event appends, visibility aggregation, character projection refresh |
| `src/tools/support/narrative-influence.ts` | Turn-lifecycle functions for pending narrative influences (not tools) |
| `src/tools/<domain>.ts` | One file per domain: `dice`, `rules`, `characters`, `scene`, `owned-items`, `powers`, `encounter-entities`, `runtime-state`, `effects`, `recovery`, `narrative`, `cadence`, `resolution` |
| `src/tools/index.ts` | Re-exports only |
| `src/engine/tool-registry.ts` | Legacy registry plus bridge during migration; deleted in Task 11 |
| `src/engine/runtime-tool-adapter.ts`, `src/engine/narrative-tool-adapter.ts` | Emptied domain by domain; deleted in Tasks 7 and 8 |
| `tests/tools/support/fake-tool-context.ts` | `createFakeToolContext` for unit tests |
| `tests/tools/tool-fixtures.ts` | One input and output fixture per tool |
| `tests/tools/*.test.ts` | Infrastructure, table contract, and per-domain tests |

---

### Task 1: Snapshot what Codex sees in `tools/list`

**Files:**
- Modify: `tests/mcp/server-stdio.test.ts` (append one `it`, do not touch existing cases)
- Create: `tests/mcp/__snapshots__/tools-list.json` (generated)
- Modify: `.prettierignore` (add `tests/mcp/__snapshots__/`)

**Interfaces:**
- Produces: the golden `tools/list` contract every later task compares against.

- [ ] **Step 1: Add the snapshot test**

```ts
it('lists the same tool contracts as the committed snapshot', async () => {
  const { client } = await startLiveSessionWithMcpClient();
  const { tools } = await client.listTools();
  const contracts = [...tools]
    .sort((left, right) => left.name.localeCompare(right.name))
    .map(({ name, description, inputSchema, outputSchema }) => ({
      name,
      description,
      inputSchema,
      outputSchema
    }));

  await expect(`${JSON.stringify(contracts, null, 2)}\n`).toMatchFileSnapshot(
    './__snapshots__/tools-list.json'
  );
});
```

If `tests/support/expect.js` does not expose `toMatchFileSnapshot`, import `expect` from `vitest` for this case only.

- [ ] **Step 2: Generate the snapshot on unchanged production code**

Run: `npx vitest run tests/mcp/server-stdio.test.ts -u`
Expected: PASS, and `tests/mcp/__snapshots__/tools-list.json` is created with 57 tools. `promote_narrative_state` has no `outputSchema` key (this is the bug behind IBC 1).

- [ ] **Step 3: Run it again without `-u`**

Run: `npx vitest run tests/mcp/server-stdio.test.ts`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add tests/mcp/server-stdio.test.ts tests/mcp/__snapshots__/tools-list.json .prettierignore
git commit -m "test: snapshot the MCP tools/list contract over stdio (SW-20)"
```

---

### Task 2: Tool infrastructure

**Files:**
- Create: `src/tools/context.ts`, `src/tools/schemas.ts`, `src/tools/define-tool.ts`, `src/tools/registry.ts`, `src/tools/tool-table.ts`, `src/tools/support/scope.ts`, `src/tools/support/runtime-events.ts`, `src/tools/index.ts`
- Create: `tests/tools/support/fake-tool-context.ts`, `tests/tools/define-tool.test.ts`, `tests/tools/registry.test.ts`, `tests/tools/support/scope.test.ts`
- Modify: `src/engine/runtime-tool-adapter.ts` (import the moved helpers from `src/tools/support/*` instead of defining them)

**Interfaces:**
- Produces (`src/tools/context.ts`):
  - `type ToolEventMetadata = { turnId: string; policyVersionId: number }`
  - `type ToolContext` with these fields:
    - Everything in today's `RuntimeToolAdapterInput` (`runtime-tool-adapter.ts:89-133`), with `ownedRuntimeCollections`, `entityInstantiation`, `refreshCharacterProjection`, and `getEventMetadata: () => ToolEventMetadata | undefined` made **required**.
    - `explanations`, `pendingNarrativeInfluences`, and `narrativeStateService` from `NarrativeToolAdapterInput` (`narrative-tool-adapter.ts:99-108`).
    - `rulesPackId: string`
    - `turnContextAvailable: boolean`
    - `rules: Pick<RulesService, 'search' | 'getCompendiumEntry' | 'searchCompendium' | 'getRelated' | 'buildPlayBundle'>`
    - `sessions: Pick<SessionRepository, 'getSceneState' | 'setSceneState'>`
    - `checkpoints: Pick<CheckpointService, 'load'>`
    - `saveCheckpoint: (label: string) => Promise<string>`
    - `listScopedCharacterSummaries: () => CharacterSummary[]`
    - `characterService: Pick<CharacterService, 'exportCharacter' | 'reloadCharacter'>`
    - `cadenceService: Pick<CadenceService, 'getCadenceState' | 'execute'>`
    - `resolutionService: Pick<ResolutionService, 'resolveCheck' | 'resolveSave' | 'resolveAttack' | 'resolveContest'>`

    Use whatever the real service types are called in their modules. Move the `*Like` helper types out of the adapters into this file.
- Produces (`src/tools/schemas.ts`), each with today's JSON Schema unless the spec says otherwise:
  - `nonEmptyStringInputSchema = z.string().trim().min(1)`
  - `stringOrNumberIdInputSchema`: `z.union([nonEmptyStringInputSchema, z.number()])` piped to a string
  - `stringOrIntIdInputSchema`: the same with `z.number().int()`
  - `runtimeSubjectRefInputSchema`: strict `{ kind: runtimeSubjectKindSchema, id: nonEmptyStringInputSchema }`
  - `characterSubjectRefInputSchema`: non-strict `{ kind: z.literal('character'), id: nonEmptyStringInputSchema }`
  - `packScopedRefInputSchema`: non-strict `{ kind, id }`, both `nonEmptyStringInputSchema`. Do not reuse `capabilities/types.ts`'s strict schema; it would add `additionalProperties: false`.
  - Output schemas, copied from `server.ts` unchanged: `runtimeSubjectRefOutputSchema` (strict), `packScopedRefOutputSchema`.
  - Reuse `visibilitySchema` (`src/audit/types.ts`), `runtimeSubjectKindSchema` (`src/runtime-subjects/types.ts`), and `narrativeRefKindSchema` (`src/narrative-state/types.ts`). Do not copy them.
- Produces (`src/tools/define-tool.ts`):

```ts
export type ToolSpec<I extends z.ZodObject, O extends z.ZodObject> = {
  name: string;
  description: string;
  input: I;
  output: O;
  isAvailable?: (ctx: ToolContext) => boolean;
  handler: (input: z.output<I>, ctx: ToolContext) => Promise<z.output<O>>;
};

export type Tool = {
  readonly name: string;
  readonly description: string;
  readonly input: z.ZodObject;
  readonly output: z.ZodObject;
  isAvailable(ctx: ToolContext): boolean;
  invoke(rawInput: unknown, ctx: ToolContext): Promise<Record<string, unknown>>;
};

export function defineTool<I extends z.ZodObject, O extends z.ZodObject>(spec: ToolSpec<I, O>): Tool;
```

  `invoke` does three things, in order:
  1. `safeParse` the input. On failure, throw `new Error(\`Input validation error: Invalid arguments for tool ${name}: ${getParseErrorMessage(error)}\`)`, with `getParseErrorMessage` imported from `@modelcontextprotocol/sdk/server/zod-compat.js`.
  2. Call the handler.
  3. `safeParse` the result against the output schema. On failure, throw `Output validation error: Invalid structured content for tool ${name}: …`. On success, return the handler's original value, not the parsed copy.

  `isAvailable` defaults to `true`. The closure over `spec` keeps the generics, so no cast is needed.
- Produces (`src/tools/registry.ts`):

```ts
export type RegisteredTool = {
  readonly name: string;
  readonly description: string;
  readonly input: z.ZodObject;
  readonly output: z.ZodObject;
  invoke(rawInput: unknown): Promise<Record<string, unknown>>;
};

export type ToolRegistry = {
  readonly tools: readonly RegisteredTool[];
  execute(name: string, input: unknown): Promise<unknown>;
};

export function createToolRegistry(ctx: ToolContext, table?: readonly Tool[]): ToolRegistry; // table defaults to toolTable
```

  `createToolRegistry` throws `Duplicate tool name: <name>` at creation. `tools` holds only the available tools, bound to `ctx`. `execute` for a name not in `tools` throws `Unknown tool: <name>`.
- Produces: `toolTable: readonly Tool[]` in `src/tools/tool-table.ts`. It starts empty.
- Produces (`src/tools/support/scope.ts`), moved from `runtime-tool-adapter.ts:350-392`:

```ts
type ScopeContext = Pick<ToolContext, 'characters' | 'campaignId' | 'systemModuleId' | 'systemModuleVersion'>;
export function assertScopedCharacter(ctx: ScopeContext, characterId: string): CharacterRecord; // throws `Character not found: <id>`
export function assertScopedSubject(ctx: ScopeContext, subject: RuntimeSubjectRef): RuntimeSubjectRef;
export function assertScopedCollectionOwner(ctx: ScopeContext, owner: RuntimeSubjectRef): RuntimeSubjectRef;
```

- Produces (`src/tools/support/runtime-events.ts`), moved from `runtime-tool-adapter.ts:222-347` and `:394-438` with the same payloads:
  - `aggregateRuntimeEventVisibility`
  - `appendResourceStateChangedEvent`
  - `appendEffectStateChangedEvent`
  - `appendCharacterStateReconciledEvent(ctx: Pick<ToolContext, 'eventLog' | 'sessionId' | 'resourceRepo' | 'getEventMetadata'>, input: { characterId: string; reconciliation: CharacterStateReconciliation }): void`
  - `refreshCharacterProjection(ctx, characterId, reason): void`

  The adapter keeps working by importing these.
- Produces: `createFakeToolContext(overrides?: Partial<ToolContext>): ToolContext` in `tests/tools/support/fake-tool-context.ts`. Every service method throws `fake ToolContext: <field>.<method> not stubbed`. `transaction` runs the work directly. `getEventMetadata` returns `undefined`. `turnContextAvailable` is `true`. The identity defaults are `campaign-1`, `session-1`, `example-fantasy`, `0.2.0`, and `pack-1`. `eventLog.append` records `{ sessionId, kind, payload, visibility, metadata }` into an array exposed as `fakeEvents(ctx)`.

- [ ] **Step 1: Write `tests/tools/define-tool.test.ts`** against a local spec: `echo`, with input `{ text: nonEmptyStringInputSchema }` and output `z.object({ text: z.string() }).strict()`.
  - `it('passes trimmed input to the handler')`: `invoke({ text: '  hi  ' }, ctx)` resolves `{ text: 'hi' }`.
  - `it('rejects invalid input before calling the handler')`: `invoke({ text: '   ' }, ctx)` rejects `/^Input validation error: Invalid arguments for tool echo: /`, and a handler spy was not called.
  - `it('rejects handler output that breaks a strict output schema')`: the handler returns `{ text: 'x', extra: 1 }`, and the call rejects `/^Output validation error: Invalid structured content for tool echo/`.
  - `it('is available unless isAvailable says otherwise')`.
- [ ] **Step 2: Write `tests/tools/registry.test.ts`.**
  - `it('throws on duplicate tool names')`.
  - `it('lists only available tools')`: a tool with `isAvailable: (ctx) => ctx.turnContextAvailable`, and `createFakeToolContext({ turnContextAvailable: false })`.
  - `it('answers Unknown tool for unavailable and unknown names')`: rejects `Unknown tool: gated` and `Unknown tool: nope`.
  - `it('executes through invoke')`.
- [ ] **Step 3: Write `tests/tools/support/scope.test.ts`.** Cover characters from another campaign, from other module coordinates, and missing characters (all reject `Character not found: <id>`), encounter-entity subjects passing `assertScopedSubject`, and `assertScopedCollectionOwner` rejecting encounter entities with `Phase 1 owned runtime collections only support character owners`.
- [ ] **Step 4: Run the tests and confirm they fail** (modules missing).
Run: `npx vitest run tests/tools`
Expected: FAIL.
- [ ] **Step 5: Implement the files listed above.** Re-point `runtime-tool-adapter.ts` to the moved helpers.
- [ ] **Step 6: Run the new tests and the adapter tests.**
Run: `npx vitest run tests/tools tests/engine/runtime-tool-adapter.test.ts tests/engine/narrative-tool-adapter.test.ts`
Expected: PASS.
- [ ] **Step 7: Run the full verification set from Global Constraints.** Expected: all pass.
- [ ] **Step 8: Commit** with `refactor: add tool definition, context and registry infrastructure (SW-20)`.

---

### Task 3: Bridge wiring, MCP loop, and table contract test

**Files:**
- Modify: `src/engine/tool-registry.ts`. Rename `createToolRegistry` → `createLegacyToolRegistry`, and add the bridge.
- Modify: `src/engine/persistent-tool-registry.ts`. Build `ToolContext`, then return the bridged `ToolRegistry`.
- Modify: `src/app/bootstrap.ts`. Build `ToolContext`, bridge, and set `TurnHelpers.registry: ToolRegistry`.
- Modify: `src/mcp/server.ts`. Loop over `registry.tools`. `resolutionResultSchema`, `runtimeEffectStateSchema`, `runtimeResourceStateSchema`, and `runtimeStateEnvelopeSchema` stay exported from `server.ts` for the whole migration, because tests (including the unchanged stdio cases) import them from there. When a later task moves one into `src/tools/`, `server.ts` re-exports it from its new home.
- Modify: `tests/mcp/server.test.ts`, `tests/engine/tool-registry.test.ts` (rename only).
- Create: `tests/tools/tool-fixtures.ts`, `tests/tools/tool-table.test.ts`.

**Interfaces:**
- Consumes: `ToolContext`, `createToolRegistry`, `ToolRegistry`, and `RegisteredTool` from Task 2.
- Produces: `bridgeToolRegistries(next: ToolRegistry, legacy: { execute(name: string, input: Record<string, unknown>): Promise<unknown> }): ToolRegistry` in `src/engine/tool-registry.ts`.
  - `tools` is `next.tools`.
  - `execute` routes names in `next.tools` to `next` and everything else to `legacy`.
  - Non-object input for a legacy name throws `Invalid arguments for tool <name>: expected an object`. Use a type guard, not a cast.
- Produces: in both wiring sites, `turnContextAvailable` is `true` in `bootstrap.ts` and `options.turnContextFile !== undefined` in `persistent-tool-registry.ts`. `saveCheckpoint` is each site's current implementation. Spec, "Author's call": the missing-session difference stays.
- Produces: `toolFixtures: ReadonlyMap<string, { input: Record<string, unknown>; output: Record<string, unknown> }>` in `tests/tools/tool-fixtures.ts`.
  - It holds one entry for each of the 57 MCP tools. Build it from `runtimeToolInputs` / `runtimeToolOutputs` in `tests/mcp/runtime-tool-fixtures.ts`, and add entries for the 13 tools not covered there.
  - `output` is the MCP reply shape (what `structuredContent` carries).
- Produces (MCP loop in `startMcpServer`, placed before the remaining manual registrations):

```ts
for (const tool of registry.tools) {
  server.registerTool(
    tool.name,
    { description: tool.description, inputSchema: tool.input, outputSchema: tool.output },
    async (args) => buildReply(await tool.invoke(args))
  );
}
```

- [ ] **Step 1: Write `tests/tools/tool-table.test.ts`.** It iterates `toolTable`, which is empty now, so the per-tool cases start running as domains land.
  - `it('has a fixture for every tool')`.
  - `it.each` over table tools:
    - `'%s accepts its fixture input'`.
    - `'%s parses its input idempotently'`: `tool.input.parse(tool.input.parse(fixture.input))` deep-equals `tool.input.parse(fixture.input)`.
    - `'%s accepts its fixture output'`.
    - `'%s converts to JSON Schema'`: `z.toJSONSchema(tool.input, { io: 'input' })` and `z.toJSONSchema(tool.output, { io: 'output' })` do not throw.
  - Add one placeholder assertion so the file passes with an empty table: `expect(new Set(toolTable.map((t) => t.name)).size).toBe(toolTable.length)`.
- [ ] **Step 2: Update `tests/mcp/server.test.ts`.**
  - Make the mocked `createPersistentToolRegistry` return `{ tools: mcpHarness.tableTools, execute: mcpHarness.execute }`, with `tableTools` reset to `[]`.
  - Add `it('registers every registry tool through the loop and wraps its result')`. It pushes one fake `RegisteredTool` (`name: 'fake_tool'`). It asserts `registerTool` was called with `('fake_tool', { description, inputSchema: input, outputSchema: output }, handler)`, and that `handler({ a: 1 })` returns `{ content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out }`.
  - Change the forwarding `it.each(runtimeToolNames)` and the order test to cover only names still registered manually: `runtimeToolNames.filter((name) => mcpHarness.tools.has(name))`, compared as a set, not as an order.
- [ ] **Step 3: Run and see the new server test fail.**
Run: `npx vitest run tests/mcp/server.test.ts tests/tools/tool-table.test.ts`
Expected: FAIL on the loop test.
- [ ] **Step 4: Implement the bridge, both contexts, and the loop.** Delete nothing from the legacy path yet.
- [ ] **Step 5: Run the full verification set.** Expected: all pass, and `tools-list.json` is unchanged (`git diff --exit-code tests/mcp/__snapshots__`).
- [ ] **Step 6: Commit** with `refactor: route tools through a bridged registry and register MCP tools in a loop (SW-20)`.

---

### Domain task recipe (Tasks 4–10)

Every domain task follows the same steps. Each task section below lists only what is specific to it.

1. Write `tests/tools/<domain>.test.ts` with `createFakeToolContext`, or with a real-database context where the task says so. The tests drive the tools through `createToolRegistry(ctx, <domainTools>).execute(...)`. Run them and see them fail.
2. Create `src/tools/<domain>.ts` exporting `<domain>Tools: readonly Tool[]`. Move each tool's MCP description and schemas from `server.ts` unchanged, except where an IBC applies. Inputs use the shared `*InputSchema` helpers, so every required non-empty string is trimmed (IBC 2). Move the handler body from the adapter or the wiring literal named in the task.
3. Add `...<domain>Tools` to `toolTable`.
4. In the same commit, delete those tools from:
   - the manual registrations in `server.ts`,
   - the legacy `switch` cases, `normalize*` helpers, and `*ToolInput` types,
   - the `ToolDeps` entries,
   - the matching entries in both wiring literals,
   - the matching legacy tests in `tests/engine/tool-registry.test.ts`,
   - the matching adapter tests, after porting them.
5. Move that domain's schema tests from `tests/mcp/server.test.ts` into `tests/tools/<domain>.test.ts`, importing the tool definitions.
6. Adjust `tests/engine/persistent-tool-registry.test.ts` and `tests/app/live-session.test.ts` only for the IBCs this task applies.
7. Run the full verification set. `tools-list.json` must be unchanged, or changed only by this task's IBCs. Re-run with `-u` only in that case, and check the diff.
8. Commit with `refactor: move <domain> tools into src/tools (SW-20)`. Mention the IBCs it applies.

---

### Task 4: `dice` and `rules` tools

**Files:** Create `src/tools/dice.ts` and `src/tools/rules.ts`, with tests `tests/tools/dice.test.ts` and `tests/tools/rules.test.ts`.

**Interfaces:**
- Produces: `diceTools` (`roll_dice`) and `rulesTools` (`lookup_rules`, `get_compendium_entry`, `search_compendium`, `get_related_compendium`, `build_play_rules_bundle`).
- Handler sources: `rollDice` from `src/engine/dice.ts`. The rules handlers come from the wiring literal at `persistent-tool-registry.ts:633-675`: `rules.*` calls with `packId: ctx.rulesPackId`, plus the `rules_lookup` event and `.slice(0, 5)` for `lookup_rules`. Handlers return the wrapped shapes `{ hits }`, `{ entry }`, `{ records }`, `{ related }`, `{ bundle }` (IBC 10).
- `get_related_compendium` input: `relationshipKinds` and `targetKinds` get `.min(1)`, and `direction` gets `.default('outbound')` (IBC 3).

- [ ] **Step 1: Write the tests.**
  - `it('rolls deterministically')`: `{ notation: '2d6+1', seed: 42 }` gives `{ notation: '2d6+1', rolls: [3, 5], modifier: 1, total: 9 }`.
  - `it('scopes lookups to the pinned pack and logs rules_lookup')`: a `rules.search` stub sees `{ packId: 'pack-1' }`, and the result is `{ hits }` limited to 5 entries.
  - `it('defaults related direction to outbound')`.
  - `it('rejects empty relationshipKinds before calling rules')`.
  - `it('rejects a whitespace-only compendium kind before calling rules')`.
- [ ] **Step 2: Apply the recipe.**
- [ ] **Step 3: Snapshot check.** Run `npx vitest run tests/mcp/server-stdio.test.ts -u`. The diff may show only `minItems: 1` on `relationshipKinds` and `targetKinds` and `default: "outbound"` on `direction`.
- [ ] **Step 4: Commit** (IBC 3, 10).

---

### Task 5: `characters` and `scene` tools

**Files:** Create `src/tools/characters.ts` and `src/tools/scene.ts`, with tests `tests/tools/characters.test.ts` and `tests/tools/scene.test.ts`.

**Interfaces:**
- Produces: `characterTools` (`list_characters`, `export_character_yaml`, `reload_character_yaml`) and `sceneTools` (`get_scene_state`, `update_scene_state`, `save_checkpoint`, `load_checkpoint`).
- Handler sources: the wiring literal at `persistent-tool-registry.ts:676-747`.
  - `reload_character_yaml` runs `ctx.transaction` around `characterService.reloadCharacter`, then calls `appendCharacterStateReconciledEvent`.
  - `update_scene_state` returns `{ ok: true, scene }` everywhere (IBC 8).
  - `load_checkpoint` reads only `checkpointId` (IBC 9) and returns `{ checkpoint }`.
  - `list_characters` returns `{ characters }` (IBC 10).
  - `save_checkpoint` calls `ctx.saveCheckpoint`.

- [ ] **Step 1: Write the tests.**
  - `it('rejects out-of-scope characters for export and reload')`: rejects `Character not found: pc-x`.
  - `it('appends character_state_reconciled when reload changes runtime state')`, using `fakeEvents`.
  - `it('returns the saved scene from update_scene_state')`.
  - `it('ignores an id alias for load_checkpoint')`: `{ id: 'cp_1' }` is rejected as invalid input.
  - `it('rejects a whitespace-only checkpoint label')`.
- [ ] **Step 2: Apply the recipe.** `bootstrap.ts` keeps calling its own `saveCheckpoint` for the checkpoint command.
- [ ] **Step 3: Commit** (IBC 8, 9, 10). The snapshot must be unchanged.

---

### Task 6: `owned-items`, `powers`, and `encounter-entities` tools

**Files:** Create `src/tools/owned-items.ts`, `src/tools/powers.ts`, and `src/tools/encounter-entities.ts`, with tests `tests/tools/owned-items.test.ts`, `tests/tools/powers.test.ts`, and `tests/tools/encounter-entities.test.ts`.

**Interfaces:**
- Produces: `ownedItemTools`, `powerTools`, and `encounterEntityTools`.
- Handler sources: `runtime-tool-adapter.ts:440-643`, moved with the same transactions, events (`owned_item_granted`, `owned_item_location_changed`, `power_prepared`, `power_unprepared`, `encounter_entity_instantiated`, `encounter_entity_removed`), and projection refresh reasons. Remove `collectionHandlers` and `encounterEntityHandlers` from the adapter.
- Tests: port the matching cases from `tests/engine/runtime-tool-adapter.test.ts` and `tests/engine/tool-registry.test.ts:922-1212`. Use a real-database context helper, `seedToolContext()` in `tests/tools/support/seed-tool-context.ts`, built the way `seedRuntimeAdapter` (`runtime-tool-adapter.test.ts:25`) builds its adapter. Tasks 7 and 8 reuse it.

- [ ] **Step 1: Write the tests.** Port the existing scenarios. Add:
  - `it('rejects a non-positive quantity before calling the collection service')`.
  - `it('rejects encounter-entity owners for collections')`.
  - `it('rejects a whitespace-only reasonCode for remove_encounter_entity')`.
- [ ] **Step 2: Apply the recipe.**
- [ ] **Step 3: Commit.** The snapshot must be unchanged.

---

### Task 7: `runtime-state`, `effects`, and `recovery` tools

**Files:** Create `src/tools/runtime-state.ts`, `src/tools/effects.ts`, and `src/tools/recovery.ts`, with tests `tests/tools/runtime-state.test.ts`, `tests/tools/effects.test.ts`, and `tests/tools/recovery.test.ts`. Delete `src/engine/runtime-tool-adapter.ts` and `tests/engine/runtime-tool-adapter.test.ts`.

**Interfaces:**
- Produces tools: `runtimeStateTools` (`get_character_runtime_state`, `spend_resource`, `restore_resource`, `set_resource_value`), `effectTools` (`apply_effect`, `remove_effect`, `evaluate_effect_expiry`, `expire_effects`), and `recoveryTools` (`apply_recovery`).
- Produces exported subject functions, not tools and not exported from `src/tools/index.ts`. Their bodies come from `runtime-tool-adapter.ts:653-1064`:

```ts
// runtime-state.ts
export function getSubjectRuntimeState(ctx: ToolContext, subject: RuntimeSubjectRef): SubjectRuntimeState;
export function spendSubjectResource(ctx: ToolContext, input: { subject: RuntimeSubjectRef; resourceId: string; amount: number; reasonCode: string }): ResourceMutationResult;
export function restoreSubjectResource(ctx: ToolContext, input: { subject: RuntimeSubjectRef; resourceId: string; amount: number; reasonCode: string }): ResourceMutationResult;
export function setSubjectResourceValue(ctx: ToolContext, input: { subject: RuntimeSubjectRef; resourceId: string; value: number; reasonCode: string }): ResourceMutationResult;
// effects.ts
export function applySubjectEffect(ctx: ToolContext, input: { subject: RuntimeSubjectRef; effectId: string; reasonCode: string; state?: Record<string, unknown> }): ApplyEffectResult;
export function evaluateSubjectEffectExpiry(ctx: ToolContext, input: { subject: RuntimeSubjectRef; context: EffectExpiryContext }): EffectExpiryEvaluation;
// recovery.ts
export function applySubjectRecovery(ctx: ToolContext, input: { subject: RuntimeSubjectRef; recoveryId: string; context: RecoveryContext; reasonCode: string }): RecoveryApplicationResult;
```

  Each character tool builds `{ kind: 'character', id: characterId }` and calls its subject function inside `ctx.transaction`.
- Removes: the seven legacy cases `get_runtime_state`, `spend_subject_resource`, `restore_subject_resource`, `set_subject_resource_value`, `apply_subject_effect`, `evaluate_subject_effect_expiry`, `apply_subject_recovery`, and their legacy tests (IBC 11).
- `appendCharacterStateReconciledEvent` callers in `bootstrap.ts` and `persistent-tool-registry.ts` switch to `src/tools/support/runtime-events.ts`, with each site's `ToolContext`.
- `expire_effects`: the duplicate-duration check stays a domain error (`Duplicate duration update for effect state <id>`), raised before duration payloads are validated, matching `tool-registry.ts:595-627`. A `superRefine` on the input schema, or the handler, are both acceptable, as long as the test below passes.
- Output types: `exclusiveSlotKey: string | null` from repositories becomes optional through the moved `normalizeRuntimeEffectState`, not through a cast.

- [ ] **Step 1: Port all of `tests/engine/runtime-tool-adapter.test.ts`** onto `seedToolContext()`. Keep every scenario. The encounter-entity scenario at `:520` calls `spendSubjectResource(ctx, …)` directly.
- [ ] **Step 2: Port the effect, resource, and recovery cases from `tests/engine/tool-registry.test.ts`** (`:742-920`, `:1213-1461`, `:1917-2168`). Assert rejection, not the old wording. Add:
  - `it('passes a numeric effect state id 0 as "0"')`.
  - `it('rejects a whitespace-only reasonCode before calling the resource service')`.
  - `it('rejects a duplicate duration update before validating a later duration payload')`.
- [ ] **Step 3: Apply the recipe.** Delete the adapter file and its test file once nothing imports them.
- [ ] **Step 4: Commit** (IBC 2, 4, 7, 11). The snapshot must be unchanged.

---

### Task 8: `narrative` tools and the `promote_narrative_state` fix

**Files:**
- Create: `src/tools/narrative.ts`, `src/tools/support/narrative-influence.ts`, `tests/tools/narrative.test.ts`, `tests/tools/support/narrative-influence.test.ts`.
- Modify: `tests/mcp/server-stdio.test.ts` (append one case), `tests/engine/persistent-tool-registry.test.ts`, `tests/mcp/__snapshots__/tools-list.json`.
- Delete: `src/engine/narrative-tool-adapter.ts`, `tests/engine/narrative-tool-adapter.test.ts`.

**Interfaces:**
- Produces: `narrativeTools`, covering the 8 narrative tools.
  - Descriptions and enums come from `server.ts:373-561`. Each enum is defined once in `narrative.ts`, and `narrativeRefKindSchema` is reused.
  - Ids use `stringOrNumberIdInputSchema` (IBC 4).
  - `record_narrative_influence` has `isAvailable: (ctx) => ctx.turnContextAvailable`. Remove the `if (options.turnContextFile)` block from `server.ts`.
  - Handler bodies come from `narrative-tool-adapter.ts:234-500`.
- `promote_narrative_state` output becomes `z.object({ row: narrativeStateRowSchema }).strict()`, and the handler returns `{ row }` (IBC 1).
- Produces, moved from `narrative-tool-adapter.ts:177-232` with the same behavior:

```ts
export function finalizePendingNarrativeInfluences(ctx: NarrativeInfluenceContext, context: { turnId: string; policyVersionId: number; outcomeEventId: number }): OwnerAuditEntry[];
export function drainPendingNarrativeInfluencesForSession(ctx: NarrativeInfluenceContext, sessionId: string): OwnerAuditEntry[];
export function discardPendingNarrativeInfluences(ctx: NarrativeInfluenceContext, turnId: string): void;
// NarrativeInfluenceContext = Pick<ToolContext, 'transaction' | 'eventLog' | 'sessionId' | 'explanations' | 'pendingNarrativeInfluences'>
```

  `bootstrap.ts:884`, `:1692`, and `:1719` call these with its `ToolContext`.

- [ ] **Step 1: Add the stdio regression case**, appended and with no existing case touched.

```ts
it('promotes a narrative state over MCP', async () => {
  const { client } = await startLiveSessionWithMcpClient();
  await callTool(client, 'register_narrative_ref', { refKind: 'npc', refId: 'seer', displayName: 'The Seer' });
  await callTool(client, 'register_narrative_ref', { refKind: 'npc', refId: 'oracle', displayName: 'The Oracle' });
  const relationship = z.object({ id: z.string() }).parse(
    await callTool(client, 'upsert_relationship_state', {
      kind: 'trust',
      source: { kind: 'npc', id: 'seer' },
      target: { kind: 'npc', id: 'oracle' },
      summary: 'The seer trusts the oracle.'
    })
  );

  await expect(
    callTool(client, 'promote_narrative_state', { stateType: 'relationship', stateId: relationship.id, promotion: 'gm_context' })
  ).resolves.toEqual({ row: expect.objectContaining({ id: relationship.id, promotion: 'gm_context' }) });
});
```

- [ ] **Step 2: Run it and confirm it fails on the current code.** `callTool` surfaces `isError` as a rejection (check the helper). If it does not, assert on the error text.
Run: `npx vitest run tests/mcp/server-stdio.test.ts -t "promotes a narrative state"`
Expected: FAIL, with the reply carrying `Cannot read properties of undefined (reading '_zod')`.
- [ ] **Step 3: Port** `tests/engine/narrative-tool-adapter.test.ts` (tool scenarios go to `narrative.test.ts`, lifecycle scenarios to `narrative-influence.test.ts`), the narrative cases of `tests/engine/tool-registry.test.ts:1462-1916`, and the narrative schema tests in `tests/mcp/server.test.ts:334-434`. Add:
  - `it('passes numeric state id 0 as "0" to promote and resolve')`. This includes `replacementStateId: 0` → `'0'`.
  - `it('rejects a whitespace-only summary before calling the narrative service')`.
- [ ] **Step 4: Move the turn-context test.** In `tests/engine/persistent-tool-registry.test.ts`, add `it('omits record_narrative_influence without a turn-context file')`. It asserts that `registry.tools` lacks the tool and that `execute` rejects `Unknown tool: record_narrative_influence`. Delete the matching `server.test.ts` case.
- [ ] **Step 5: Apply the recipe.**
- [ ] **Step 6: Snapshot.** Run with `-u`. The diff may show only the new `outputSchema` for `promote_narrative_state`.
- [ ] **Step 7: Commit** with `fix: make promote_narrative_state return { row } and move narrative tools into src/tools (SW-20)` (IBC 1, 4).

---

### Task 9: `cadence` tools

**Files:** Create `src/tools/cadence.ts` and `tests/tools/cadence.test.ts`.

**Interfaces:**
- Produces: `cadenceTools`, covering the 15 tools from `get_cadence_state` to `interrupt_rest`.
  - Schemas come from `server.ts:1299-1655`, with ids trimmed (IBC 2) and `start_rest.subjects` using `characterSubjectRefInputSchema` with `.min(1)`.
  - Each handler builds its `CadenceCommand` from the typed input with no casts, and calls `ctx.cadenceService.execute`. `get_cadence_state` calls `getCadenceState`.
  - Optional fields (`encounterId`, `travelStateId`, `restStateId`, `sideKey`, `score`, `tieBreaker`) are omitted from the command when absent, not set to `undefined`. If `CadenceCommand` requires the key, match whatever the legacy switch produced.

- [ ] **Step 1: Write the tests.**
  - Port `tests/engine/tool-registry.test.ts:230-420` and `:547-593`.
  - Move `start_rest accepts character subjects only` from `server.test.ts`.
  - Add `it('trims combatant ids before building the cadence command')`.
  - Add `it('omits absent optional ids from the cadence command')`.
- [ ] **Step 2: Apply the recipe.**
- [ ] **Step 3: Commit** (IBC 2). The snapshot must be unchanged.

---

### Task 10: `resolution` tools

**Files:** Create `src/tools/resolution.ts` and `tests/tools/resolution.test.ts`.

**Interfaces:**
- Produces: `resolutionTools` (`resolve_check`, `resolve_save`, `resolve_attack`, `resolve_contest`).
  - Schemas come from `server.ts:233-258` and `:635-682`. `resolutionResultSchema` moves here, and `server.ts` re-exports it.
  - Handlers call `ctx.resolutionService.resolve*` and append `resolution_resolved` with `resolutionEventVisibility(result)` (`persistent-tool-registry.ts:752-797`).
  - The typed input must be assignable to `CheckResolutionRequest` and its siblings in `src/resolution/types.ts` without a cast. If it is not, change the request types to the schema's `z.output` types. The four `input as …Request` casts disappear.
  - `requestedClassification: undefined` keys from the old destructuring are no longer forwarded.

- [ ] **Step 1: Write the tests.**
  - Port `tests/engine/tool-registry.test.ts:594-741`.
  - Add `it('logs a hidden-roll resolution with hidden visibility')`.
  - Add `it('rejects an unknown participant source before calling the resolution service')`.
- [ ] **Step 2: Apply the recipe.**
- [ ] **Step 3: Commit.** The snapshot must be unchanged.

---

### Task 11: Remove the legacy path and finish

**Files:**
- Delete: `src/engine/tool-registry.ts` and `tests/engine/tool-registry.test.ts`, once every case has been ported or deleted.
- Modify: `src/engine/persistent-tool-registry.ts` and `src/app/bootstrap.ts` to use `createToolRegistry(ctx)` directly.
- Modify: `src/mcp/server.ts`. Only CLI parsing, building the registry, the loop, `buildReply`, the stdio connect, and the schema re-exports from Task 3 remain.
- Modify: `tests/mcp/server.test.ts`. Drop the legacy forwarding tests and `runtime-tool-fixtures.ts` usage that no longer applies. Fold any fixture data still needed into `tests/tools/tool-fixtures.ts`.
- Modify: `docs/codex-runtime-notes.md`. Describe tool registration: `src/tools/` defines the table, and `server.ts` registers it in a loop. Mention the `tools-list.json` snapshot as the guard for what Codex sees.
- Modify: `docs/architecture/overview.md` where it describes `src/engine/tool-registry.ts`, and `AGENTS.md` "Key Paths" (add `src/tools/`, drop `src/engine/tool-registry.ts`).
- Check: `tests/providers/codex-sdk.test.ts`. `AGENTS.md` requires it whenever MCP tool schemas change. Update it only if it references moved schemas or modules.

**Interfaces:**
- Consumes: everything above. Produces nothing new.

- [ ] **Step 1: Delete the bridge, the legacy registry, `ToolDeps`, and the remaining `*ToolInput` types and `normalize*` functions.**
- [ ] **Step 2: Check the acceptance criteria mechanically.**
Run: `grep -rnE "registerTool\(" src | grep -v "src/mcp/server.ts"` → no output.
Run: `grep -rnE "switch \(name\)|ToolDeps|ToolInput\b|normalize[A-Z][a-zA-Z]*Input" src` → no output.
Run: `grep -rnE " as (Record<string, unknown>|z\.infer|[A-Z][A-Za-z]*Request)" src/tools src/mcp` → no output.
Run: `grep -rn "zod/v4" src` → no output.
Run: `grep -vE "^(export|\s|\}|$)" src/tools/index.ts` → no output (the file holds only export statements).
- [ ] **Step 3: Run the full verification set.** Expected: all pass. `git diff main -- tests/mcp/__snapshots__/tools-list.json` shows only IBC 1 and IBC 3. `git diff main -- tests/mcp/server-stdio.test.ts` shows only the two appended cases.
- [ ] **Step 4: Commit** with `refactor: remove the legacy tool registry and per-tool MCP registrations (SW-20)`.
- [ ] **Step 5: Open the pull request.** Title: `refactor: define each tool once with zod as the single source of types (SW-20)`. The body links SW-20, summarizes the approach, and repeats IBC 1–11 from the spec verbatim. No attribution line.
