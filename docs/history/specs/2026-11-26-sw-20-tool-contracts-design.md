# SW-20: Define Each Tool Once, With Zod as the Single Source of Types

- Issue: [SW-20](https://linear.app/indust-software/issue/SW-20/define-each-mcp-tool-contract-once-with-zod-as-the-single-source-of)
- Date: 2026-11-26
- Status: approach B chosen; document reviewed by a builder check; waiting for the user's approval
- Related: SW-19 (one runtime container), SW-22 (break up giant functions), SW-35 (subject-aware tools for encounter entities)

## Intent

Every deterministic tool the GM can call is written four or five times today: a zod schema in `src/mcp/server.ts`, hand-written `*ToolInput` and `ToolDeps` types and `normalize*` functions in `src/engine/tool-registry.ts`, a case in the `execute` switch, an `as` cast on the result in `server.ts`, and handler glue that is copied between `src/app/bootstrap.ts` and `src/engine/persistent-tool-registry.ts`. The copies drift. Today they already disagree on which inputs they accept, on error messages, and on what `update_scene_state` returns.

After this change each tool is defined in exactly one place: its name, description, input schema, output schema, and implementation. Types come from the schemas. The MCP server and the in-process registry both consume the same table, so a tool behaves the same whichever way it is called.

## Goals

- One tool table whose entries are `{ name, description, input, output, handler }`.
- Input and output types come only from `z.infer` (`z.input` / `z.output` where transforms make them differ).
- The MCP server registers tools in a loop. No hand-written `switch` anywhere.
- No `as` casts on tool input, and no `as` casts on tool output.
- The handler is the implementation. The glue that lives today in `createRuntimeToolAdapter`, `createNarrativeToolAdapter`, and the two `createToolRegistry({...})` literals moves into the tool handlers.
- Tools are grouped into domain modules, which covers the tool part of SW-22.

## Non-goals

- Building services once (SW-19). `bootstrap.ts` and `persistent-tool-registry.ts` still construct repositories and services separately. Each of them now builds one `ToolContext` object from those services instead of a handler literal.
- Exposing subject-aware tools over MCP or seeding encounter entity resources (SW-35).
- Enforcing campaign and session scope beyond what the code does today (SW-27).
- Renaming tools, rewording descriptions, or changing domain services.

## Anti-goals

This work fails, even if it compiles, if any of these happen:

- A change in what Codex sees or gets over MCP that is not on the list under "Intentional behavior changes". Apart from that list, tool names, JSON Schemas from `tools/list`, accepted inputs, outputs, and audit events stay the same.
- `tools/list` breaks because a schema cannot be expressed in JSON Schema (`z.bigint()`, `z.date()`, or a transform inside an output schema). See `docs/codex-runtime-notes.md`.
- `any`, an `as` cast on tool input or output, or an ESLint disable is used to make the types fit.
- Logic in an `index.ts` file. Index files only re-export.
- A tool exists in the table but is silently missing from MCP, or the other way round.

## Current state

- `src/mcp/server.ts` (1,996 lines) defines about 60 zod schemas and registers 57 tools one by one. Each handler destructures the input, calls `registry.execute(name, {...})`, and casts the result. Some results are wrapped before replying: `lookup_rules` → `{ hits }`, `list_characters` → `{ characters }`, `get_compendium_entry` → `{ entry }`, `search_compendium` → `{ records }`, `get_related_compendium` → `{ related }`, `build_play_rules_bundle` → `{ bundle }`, `load_checkpoint` → `{ checkpoint }`. `record_narrative_influence` is registered only when a turn-context file is configured.
- `src/engine/tool-registry.ts` (1,556 lines) has 64 `switch` cases. Seven of them exist only in process and are not exposed over MCP: `get_runtime_state`, `spend_subject_resource`, `restore_subject_resource`, `set_subject_resource_value`, `apply_subject_effect`, `evaluate_subject_effect_expiry`, `apply_subject_recovery`. In production nothing calls the in-process registry; the GM reaches tools only through the MCP server process.
- `src/engine/runtime-tool-adapter.ts` (1,064 lines) and `src/engine/narrative-tool-adapter.ts` (502 lines) take a bag of services (`RuntimeToolAdapterInput`, `NarrativeToolAdapterInput`) and return `handlers`. Both wiring sites already share them.
- The handler literals in `bootstrap.ts:967-1080` and `persistent-tool-registry.ts:632-777` are almost identical. Two differences: `saveScene` returns nothing in `bootstrap.ts` and `{ ok: true, scene }` in `persistent-tool-registry.ts`, and `bootstrap.ts`'s `saveCheckpoint` does not throw on a missing session. `bootstrap.ts` also calls `saveCheckpoint` from its own checkpoint command, outside any tool.
- The MCP SDK (1.32) builds input JSON Schema with `io: 'input'`, parses arguments with the zod schema, and passes the parsed (transformed) value to the handler. It validates `structuredContent` against the output schema and builds output JSON Schema with `io: 'output'`.
- The two layers accept different inputs. MCP validates strictly. The registry also coerces numbers and bigints to strings, trims strings, and throws its own messages (`reasonCode must be a non-empty string`, `owner.kind must be one of …`). Over MCP, both run in sequence: zod first, then the registry's trimming and normalization.

## Approaches considered

**A. Pure contracts plus handlers keyed by tool name.** Contracts (name, description, schemas) are pure data. A mapped type derives `ToolHandlers` from them. `bootstrap.ts` and `persistent-tool-registry.ts` supply the handler object, mostly from the existing adapters. Smallest change that meets every acceptance criterion. Contract and implementation live in different files, and the adapters and the duplicated handler literals stay.

**B. Tools carry their own handlers over a shared `ToolContext` (chosen).** Each tool definition holds its handler, `(input, ctx) => …`, written directly against services. The adapter and handler-literal glue moves into the tools. Each tool lives in one place, two layers of indirection go away (`execute` → `normalize*` → `deps.x` → `adapter.handlers.x` → service), the duplicated handler literals disappear, and `createRuntimeToolAdapter` gets split up as a side effect. Cost: a bigger diff, and the adapter tests have to move to tool-level tests.

**C. Keep `ToolDeps`, swap `normalize*` for zod.** Table entries forward to `deps.x(input)`, and `ToolDeps` is retyped with `z.infer`. Smallest diff, but every tool is still written twice (table entry and `ToolDeps` signature), and the handlers are only pass-throughs.

**Why B.** The user picked B as the cleaner end state. Its overlap with SW-19 is small: B takes only the handler glue (about 150 nearly identical lines per wiring site). The bulk of SW-19, building about 20 repositories and services twice plus startup reconciliation, stays. B also helps SW-19: `ToolContext` becomes the shape that `createRuntimeContainer()` has to return.

## Design

### Tool definition

```ts
// sketch, not final code
type ToolDefinition<I extends z.ZodObject, O extends z.ZodObject> = {
  name: string;
  description: string;
  input: I;
  output: O;
  isAvailable?: (ctx: ToolContext) => boolean;
  handler: (input: z.output<I>, ctx: ToolContext) => Promise<z.output<O>>;
};
```

- `input` and `output` are zod object schemas. Output schemas contain no transforms.
- The handler receives the parsed input and returns exactly the MCP reply shape. Wrapping such as `{ hits }` happens in the handler, so in-process and MCP callers get the same value.
- `isAvailable` covers `record_narrative_influence`, which needs a turn context. A tool without `isAvailable` is always registered.
- A `defineTool` helper keeps each tool's generics, so the table can be a heterogeneous list without `any` or casts. One way to do this: each definition closes over its own generics and exposes the operations the registry and MCP loop need. The exact typing is left to the builder, within the constraints above.

### Domain modules

New directory `src/tools/`. Proposed grouping, which the builder may adjust:

| Module | Tools |
|---|---|
| `dice.ts` | `roll_dice` |
| `rules.ts` | `lookup_rules`, `get_compendium_entry`, `search_compendium`, `get_related_compendium`, `build_play_rules_bundle` |
| `characters.ts` | `list_characters`, `export_character_yaml`, `reload_character_yaml` |
| `scene.ts` | `get_scene_state`, `update_scene_state`, `save_checkpoint`, `load_checkpoint` |
| `owned-items.ts` | `list_owned_items`, `grant_owned_item`, `set_owned_item_location` |
| `powers.ts` | `list_power_state`, `prepare_power`, `unprepare_power` |
| `runtime-state.ts` | `get_character_runtime_state`, `spend_resource`, `restore_resource`, `set_resource_value` |
| `effects.ts` | `apply_effect`, `remove_effect`, `evaluate_effect_expiry`, `expire_effects` |
| `recovery.ts` | `apply_recovery` |
| `narrative.ts` | `register_narrative_ref`, `upsert_relationship_state`, `record_narrative_consequence`, `advance_narrative_thread`, `promote_narrative_state`, `resolve_narrative_state`, `list_narrative_state`, `record_narrative_influence` |
| `encounter-entities.ts` | `instantiate_encounter_entity`, `remove_encounter_entity` |
| `cadence.ts` | `get_cadence_state`, `start_combat`, `end_combat`, `add_combatant`, `remove_combatant`, `set_initiative_order`, `advance_round`, `start_combat_turn`, `end_combat_turn`, `consume_action_slot`, `advance_time`, `set_travel_pace`, `start_rest`, `complete_rest`, `interrupt_rest` |
| `resolution.ts` | `resolve_check`, `resolve_save`, `resolve_attack`, `resolve_contest` |

Supporting files: `define-tool.ts`, `context.ts` (`ToolContext`), `registry.ts` (`createToolRegistry`), `tool-table.ts` (the assembled list), and shared schemas (runtime subject ref, pack-scoped ref, ids, visibility, narrative enums). `index.ts` only re-exports.

Shared schemas reuse domain schemas where they exist instead of copying them, for example `visibilitySchema` from `src/audit/types.ts` and `narrativeRefKindSchema` from `src/narrative-state/types.ts`. Each enum is defined once. All files import from `zod`; `server.ts` stops importing `zod/v4`.

The seven in-process-only subject tools are dropped from the table. Their subject-aware logic stays as functions in `runtime-state.ts`, `effects.ts`, and `recovery.ts`, because the character tools call it (`spend_resource` builds `{ kind: 'character', id }` and calls the subject-aware path). These functions are exported from their modules, but not from `src/tools/index.ts` and not registered as tools, so tests can keep covering encounter-entity subjects (for example the audit-payload scenario at `tests/engine/runtime-tool-adapter.test.ts:520`). SW-35 will expose them as tools. (Author's call: the builder check found that keeping them private would drop that coverage.)

### `ToolContext`

One interface holding everything handlers need. Its content is the union of what `RuntimeToolAdapterInput`, `NarrativeToolAdapterInput`, and the two handler literals use today: campaign, session, and module identity, the rules pack id, `transaction`, the event log and `getEventMetadata`, the rules service, the session repository, the checkpoint service, the character service and repository, scope helpers (`assertScopedCharacter`, `assertScopedSubject`, `listScopedCharacterSummaries`), character projection refresh and reconciliation commit, the resource, effect, and recovery services, owned collections, entity instantiation, narrative services and repositories, the cadence service, the resolution service, and the optional turn context.

- Services are typed as narrow `Pick<…>` interfaces, as the adapters do today, so tests can pass fakes.
- Everything is required except the turn-context piece, which drives `isAvailable`. The "tool not configured" errors go away. Both wiring sites already provide every service.
- `saveCheckpoint(label)` is a context function, not tool code, because `bootstrap.ts`'s checkpoint command uses it too. Each wiring site passes its current implementation, so the missing-session difference stays as it is until SW-19. (Author's call.)
- `bootstrap.ts` and `persistent-tool-registry.ts` each build one `ToolContext` from the services they already create and call `createToolRegistry(ctx)`. Shared helpers that are not tools stay reachable from outside, for example `appendCharacterStateReconciledEvent`, which startup reconciliation and `reload_character_yaml` use.

### Registry and MCP

- `createToolRegistry(ctx)` returns the available tools and `execute(name, input: unknown)`. `execute` looks the tool up (unknown name: `Unknown tool: <name>`), parses the input with the tool's schema, calls the handler, validates the result against the output schema as the MCP SDK does, and returns the handler's value.
- A validation failure in `execute` throws an error worded like the SDK's (`Invalid arguments for tool <name>: …`), so in-process and MCP errors read the same.
- `startMcpServer` builds the context through `createPersistentToolRegistry` and registers each available tool in a loop: `registerTool(name, { description, inputSchema: input, outputSchema: output }, handler)`, replying with `buildReply`. Registration order follows the table and is not part of the contract.
- `bootstrap.ts` keeps passing the registry to injected narration through `TurnHelpers` (live-session tests use it).

### Input contract

The MCP contract becomes the only contract.

- Every rule MCP callers rely on today stays: types, enums, required and optional fields, numeric bounds, ids that accept `string | number` over MCP (effect state ids, recovery ids, narrative ids), and the 1-element minimum on `start_rest.subjects` and `record_narrative_influence.stateIds`.
- Today's normalization is inconsistent. Some id fields are trimmed and about 20 others are not, and some checks exist only in registry code. The user decided (2026-11-26) to make it consistent in this PR instead of reproducing it field by field. Uniform rules:
  - Every input string that must be non-empty is trimmed first, through one shared schema (`z.string().trim().min(1)`). This applies to ids and text fields alike, in every tool.
  - Ids that accept numbers over MCP are turned into strings by the schema (`z.union([...])` piped into a string). Every number follows the same rule, including `0`. The falsy-check accidents in today's registry (`!input.id` rejecting `0`, `input.replacementStateId ? …` dropping it) are not kept.
  - Checks that live only in registry code move into the schema: non-empty `relationshipKinds` and `targetKinds` (`.min(1)`), and the `'outbound'` default for `get_related_compendium.direction`. The input JSON Schema changes accordingly (for example `minItems: 1`).
- Domain checks that are not shape checks stay domain errors raised from the handler or service, for example duplicate duration updates in `expire_effects`, unknown resources, and out-of-scope characters.
- Domain request types (`CheckResolutionRequest` and others) may stay hand-written as long as the tool's input type is assignable to them without a cast. If it is not, fix the schema or derive the domain type from the schema.

### Intentional behavior changes

These are the only allowed behavior changes. The pull request description repeats this list.

Visible over MCP (the user chose on 2026-11-26 to fix these along the way):

1. `promote_narrative_state` works. Today its output schema is a `z.union` of three row schemas. The MCP SDK accepts only object output schemas, so every call commits the promotion and its audit event and then fails output validation with `Cannot read properties of undefined (reading '_zod')`. The output becomes `{ row: narrativeStateRowSchema }`, the same shape `resolve_narrative_state` already uses for its row. `tools/list` now shows an output schema for this tool.
2. Every required non-empty string input is trimmed, including the roughly 20 id fields that are not trimmed today (`spend_resource`, cadence tools, `resolve_*` subjects, and others). For example `" pc-1 "` now finds `pc-1` instead of failing.
3. Checks that lived only in registry code are now in the input schemas, so `tools/list` shows them: `minItems: 1` on `relationshipKinds` and `targetKinds`, and the default `direction`.
4. Numeric `0` ids are accepted as `"0"`, like every other number.
5. Validation errors use the MCP SDK's format (`Input validation error: Invalid arguments for tool …`) where the registry used to throw its own wording, for example for a whitespace-only `reasonCode`.

In process only:

6. In-process callers can no longer pass numbers or bigints where MCP expects strings, or omit required fields. `String(undefined)` → `"undefined"` is no longer possible.
7. In-process validation errors are zod messages in the SDK format instead of the registry's custom messages.
8. In-process `update_scene_state` returns `{ ok: true, scene }`, matching MCP.
9. In-process `load_checkpoint` no longer accepts `id` as an alias for `checkpointId`.
10. In-process calls to the tools whose MCP reply is wrapped (listed under "Current state") return the wrapped shape (`{ hits }` and so on).
11. The seven in-process-only subject tools are removed.

## Testing

- The existing cases in `tests/mcp/server-stdio.test.ts` must pass unchanged. They are the safety net for "nothing else changes over MCP", and none of them touches the intentional changes. If one needs an edit, treat that as an unplanned behavior change and stop to check.
- Add a stdio case that calls `promote_narrative_state` over real MCP and gets a successful `{ row }` reply. This is the regression test for change 1, which no mocked test can catch.
- `tests/mcp/server.test.ts` no longer mocks a registry `execute`. It checks that the loop registers every available tool with its schemas and description, that `record_narrative_influence` is skipped without a turn context, and that replies are wrapped with `buildReply`. Schema tests import schemas from the tool modules.
- `tests/engine/tool-registry.test.ts` becomes per-domain tests under `tests/tools/`, using a fake `ToolContext` builder. Validation tests assert that bad input is rejected before a service is called, not the old wording.
- `tests/engine/runtime-tool-adapter.test.ts` and `tests/engine/narrative-tool-adapter.test.ts` move to tool-level tests and keep their scenarios: event payloads, visibility aggregation, transaction rollback, and scope checks.
- `tests/engine/persistent-tool-registry.test.ts` and `tests/app/live-session.test.ts` keep their scenarios. They are adjusted only for the intentional behavior changes.
- Per `AGENTS.md`, also check `tests/providers/codex-sdk.test.ts` and update `docs/codex-runtime-notes.md` where it describes how tools are registered.
- Run `npm run format:check`, `npm run lint`, `npm run check`, `npm test`, and `npm run module:check`.

## Delivery

One pull request on branch `feature/sw-20-define-each-mcp-tool-contract-once-with-zod-as`, squash-merged. Commits go step by step so the PR can be reviewed one commit at a time, and every commit passes all checks:

1. Infrastructure: `defineTool`, `ToolContext`, `createToolRegistry`, the MCP loop, and both wiring sites building a context, with a temporary bridge so tools not yet migrated still go through the old path.
2. One commit per domain module, moving its tools, handler glue, and tests.
3. Cleanup: delete the `switch`, the `normalize*` functions, the `*ToolInput` and `ToolDeps` types, the adapters' `handlers` maps, the bridge, and the per-tool code in `server.ts`.

How the temporary bridge works is left to the builder.

## Left to the builder

- Exact typing of `defineTool` and the heterogeneous table, within the no-`any`, no-cast, no-disable constraints.
- Final module boundaries and file names inside `src/tools/`.
- Whether `persistent-tool-registry.ts` keeps its name.
- Where the shared non-tool helpers (event appends, visibility aggregation) live.
- Whether the old adapter files remain as private helper modules or disappear.
- How to handle the SDK parsing input once and the tool definition owning the parse (parsing twice is acceptable only if every transform is idempotent).
