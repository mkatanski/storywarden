# MCP tools

How the GM's deterministic tools are written, ordered, gated and served. Read it before you add
or change a tool, its schema or its availability, or touch the MCP server or the tool registry.
The design is section 6 of `docs/architecture/design.md`, and 5.6 covers the MCP server process.

## Contents

- The tool classes
- Writing a tool
- The decorator and the call contract
- Availability
- Read-only tools
- Order and the registry
- The two paths: in process and over stdio
- Adding a tool
- Testing a tool class

## The tool classes

Tools are grouped by area, one class per file, in `src/presenters/mcp/<area>.tools.ts` of the
library that owns the area. A tool class is an `@Injectable()` provider of its library's module,
which exports it; play's `ToolRegistries` injects them all.

| Class (registration order) | Library      | Tools |
| -------------------------- | ------------ | ----- |
| `DiceTools`                | `checks`     | 1     |
| `RulesTools`               | `rules`      | 5     |
| `CharacterTools`           | `characters` | 3     |
| `SceneTools`               | `campaigns`  | 4     |
| `OwnedItemTools`           | `characters` | 3     |
| `PowerTools`               | `characters` | 3     |
| `EncounterEntityTools`     | `characters` | 2     |
| `RuntimeStateTools`        | `characters` | 4     |
| `EffectTools`              | `characters` | 4     |
| `RecoveryTools`            | `characters` | 1     |
| `NarrativeStateTools`      | `narrative`  | 7     |
| `NarrativeInfluenceTools`  | `narrative`  | 1     |
| `CombatTools`              | `combat`     | 15    |
| `ChecksTools`              | `checks`     | 4     |

57 tools in all; 56 without a turn context, because `record_narrative_influence` needs one.

## Writing a tool

A tool maps its input and session to one command or query and returns the bus's promise. The
handler does the work, the checks and the audit entry (`cqrs.md`). Every class except
`DiceTools` (pure dice rolling, no state) injects only `CommandBus` and `QueryBus`.

```ts
// libs/characters/src/presenters/mcp/effect.tools.ts
@Tool({
  name: 'apply_effect',
  description: 'Apply a live runtime effect to a character.',
  input: applyEffectInput,
  output: applyEffectResultSchema
})
applyEffect(
  { characterId, effectId, reasonCode, state }: z.output<typeof applyEffectInput>,
  session: SessionContext
): Promise<z.output<typeof applyEffectResultSchema>> {
  return this.commandBus.execute(
    new ApplyEffectCommand(session, {
      subject: characterSubject(characterId),
      effectId,
      reasonCode,
      ...(state ? { state } : {})
    })
  );
}
```

- One method per tool, with `@Tool({ name, description, input, output })`, plus `isAvailable`
  when gated and `readOnly: true` when it changes nothing (below). Its parameters are the parsed
  input and the call's `SessionContext`. A tool that reads no input names the parameter `_input`;
  a tool that needs no session leaves the second parameter out.
- The input and output schemas are module-level zod constants, because the method's types name
  them: `z.output<typeof xInput>` in, `Promise<z.output<typeof xOutput>>` out.
- A method that does synchronous work wraps it in `promiseTry` (`@storywarden/shared/util`), so a
  thrown error becomes a rejected promise with the same text.
- A tool holds no state and never reads the repositories. It reads `session.turn` only if it
  passes the turn on; the turn comes from the live session's memory, and the MCP server process
  has none.
- A method without `@Tool` is not a tool. Helpers are private methods or module-level functions.
- Schemas several areas share live in `@storywarden/core/mcp` (`common.dto.ts`) or the area's
  `dto/` folder; a schema another area reuses stays exported from the area that owns it.
- Tool names, descriptions and JSON property names are a contract with the GM model: some keep
  old words (`get_cadence_state`, the `cadence` key) on purpose (design doc 3.2).

## The decorator and the call contract

- `@Tool` (`libs/core/src/mcp/tool.decorator.ts`) records the method on its class's prototype
  when the class is defined. `toolsOf(instance)` binds the recorded methods to the instance and
  lists them in declaration order, a base class's first.
- `Tool<I, O>(options)` accepts only a method of type
  `(input: z.output<I>, session: SessionContext) => Promise<z.output<O>>` or one with fewer
  parameters. On any other method, or a `static` one, `tsc` reports TS1241 at the decorator;
  `tool.decorator.spec.ts` pins this with `@ts-expect-error` lines.
- A tool's `invoke` is `invokeTool` (`libs/core/src/mcp/tool-contract.ts`): parse the input, call
  the method, validate the result against the output schema. Its error texts match what the MCP
  SDK reports for the same failures, so in-process callers and MCP callers see the same errors.
  A domain error's message reaches the GM as it is ("Character not found: nope"), which is why
  domain errors carry plain, model-readable messages.

## Availability

A gated tool passes `isAvailable`, a predicate over the registry's options
(`ToolRegistryOptions`), asked once when the registry is built. The one option is
`turnContextAvailable`: whether the caller records the turn in progress.

```ts
@Tool({
  name: 'record_narrative_influence',
  description: 'Record a narrative influence explanation linked to the current turn.',
  input: recordNarrativeInfluenceInput,
  output: narrativeInfluenceExplanationSchema,
  isAvailable: ({ turnContextAvailable }) => turnContextAvailable
})
```

## Read-only tools

A tool that changes nothing says `readOnly: true`. It reads state, or computes its answer from its
input alone (`roll_dice`). It may log that it was called, as `lookup_rules` logs `rules_lookup`,
but it changes no other row and no file: `export_character_yaml`, a command that only writes the
sheet's YAML file, writes, and so does every tool that dispatches a command with any other write.
Read the handler before you mark a tool. The default is "writes", so a tool that forgets the flag
costs at most an empty implicit turn and a permission prompt, never a change without a turn.

```ts
@Tool({
  name: 'get_scene_state',
  description: 'Load the current persisted scene state.',
  input: getSceneStateInput,
  output: sceneStateSchema,
  readOnly: true
})
```

- The registry keeps the flag on every tool (`RegisteredTool.readOnly`, `SessionTool.readOnly`).
- An external GM's read-only call outside a turn opens no implicit turn (design doc 7.6). It still
  runs as a queued turn change, after the calls sent before it; a session that ended refuses it
  with `Session <id> has ended`. Outside a turn, the `rules_lookup` entry carries no turn: that is
  the one tool event allowed to lack one, and only because the tool is read-only.
- The MCP server lists a read-only tool with `annotations: { readOnlyHint: true }`, so a client
  may call it without asking the player. The other annotations stay at their defaults.
- `tool-providers.spec.ts` pins the read-only tools (`readOnlyTools`, 15 of them).
  `tool-providers.turn-events.spec.ts` calls each of them outside a turn and checks that no row
  changed but the event log, where only `rules_lookup` is logged, with no turn; a read-only tool
  it does not call fails it.

## Order and the registry

- `TOOL_PROVIDERS` (`libs/play/src/application/tool-server/tool-providers.ts`) lists every tool
  class in registration order; inside a class, tools register in method declaration order. That
  order is the order of `tools/list`.
- `PlayModule` provides `ToolRegistries` with a factory that injects the classes in
  `TOOL_PROVIDERS` order, so each comes from its context's module.
- `createToolRegistry(providers, options)` (`libs/core/src/mcp/tool-registry.ts`) takes
  tool-class instances only, refuses an object without `@Tool` methods, checks names are unique
  across all tools, available or not, and keeps the available ones. `registry.forSession(session)`
  binds every tool to one session, with an `invoke(rawInput)` contract.

## The two paths: in process and over stdio

Both paths serve the same registry, so the tools, their order and their contract cannot drift:

- **In process**: the live session builds its registry with `turnContextAvailable: true` and
  hands `forSession(session)`'s tools to the agent runtime (`AgentToolAccess.tools`), the only
  way the internal GM reaches them; the scripted runtime in specs calls them the same way.
- **Over stdio**: `node apps/mcp-server/dist/main.js` with the campaign, pin, session and,
  optionally, the paths as arguments; today only its specs and the e2e specs start it.
  `SessionTools` builds the registry without a turn (`turnContextAvailable: false`, so 56 tools,
  and a combat change refuses), and `StdioServer` registers each tool in order on the MCP SDK's
  server, a read-only one with `readOnlyHint: true`, and connects the stdio transport. Its logger
  writes to stderr, because stdout carries the protocol.

The repo keeps its own decorator and registry instead of `@nestjs/mcp`, which registers tools by
module scanning (no explicit order, no availability filter) and turns domain errors into
"Internal server error". The `nestjs` skill (`references/cli-and-mcp.md`) has the details.

## Adding a tool

1. Add a method with `@Tool` to the class of its area, at the place in the class where it should
   register, with module-level input and output schemas. A new area is a new
   `<area>.tools.ts` class in its library's `presenters/mcp/`, a provider of the library's module,
   exported from the module and from `index.ts`, and one entry in `TOOL_PROVIDERS` at its place.
2. Add the command or query the tool dispatches, with its handler, in the library's
   `application/` (`cqrs.md`), and list the handler in the module.
3. Add the tool's name to the registration order in
   `libs/play/src/application/tool-server/tool-providers.spec.ts` (and the counts), and its input
   and output fixture to `libs/play/src/testing/tool-fixtures/` (narrative outputs go to
   `libs/narrative/src/testing/narrative-tool-outputs.ts`).
   Add a call that succeeds to the GM turn of `tool-providers.turn-events.spec.ts` next to it,
   which fails until every tool is called and checks that each event carries the turn. A
   read-only tool also joins `readOnlyTools` in `tool-providers.spec.ts` and the read-only
   scenario of `tool-providers.turn-events.spec.ts`.
4. Test it in its area's `<area>.tools.spec.ts`.
5. Update the `tools/list` snapshot and review the diff:
   `npx nx e2e @storywarden/mcp-server-e2e -- src/mcp-stdio.spec.ts -u`.
6. Run the specs `change-impact.md` lists for tools.

Renaming a tool, a property or a description changes the contract the GM model was prompted
with; treat it as a product change, not a refactor.

## Testing a tool class

- A tool class's spec gets its class from the library's testing module, with its handlers on real
  buses over an in-memory database (`openCharacters(...)`, `openNarrative()`, `openChecks(...)`,
  `openCombat(...)`, `openRules(...)`, `openCampaigns(...)`), and calls the tools through
  `createToolRegistry([tools], { turnContextAvailable: true }).forSession(session)`, the same
  contract the GM gets. `testing.md` lists the helpers.
- To fake one call, spy on the handler's `execute` with `vi.spyOn`, and stub any other method a
  tool could reach with `notStubbed(path)` (`@storywarden/shared/testing`).
- Behaviour belongs in the handler's or the aggregate's spec; a tool spec checks the mapping and
  the contract.
- Each library's module spec injects its tool classes in the consumer and checks the tools each
  lists.
