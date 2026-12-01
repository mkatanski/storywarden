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
- Play's host tools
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
Play's host tools for an MCP client (31, `HOST_TOOL_PROVIDERS`) are a list of their own; see
"Play's host tools" below.

## Writing a tool

A tool maps its input and session to one command or query and returns the bus's promise. The
handler does the work, the checks and the audit entry (`cqrs.md`). Every class injects only
`CommandBus` and `QueryBus`.

```ts
// libs/characters/src/presenters/mcp/effect.tools.ts
@Tool({
  name: 'apply_effect',
  description: 'Apply a live runtime effect to a character or an encounter entity.',
  input: applyEffectInput,
  output: applyEffectResultSchema
})
applyEffect(
  { subject, effectId, reasonCode, state }: z.output<typeof applyEffectInput>,
  session: SessionContext
): Promise<z.output<typeof applyEffectResultSchema>> {
  return this.commandBus.execute(
    new ApplyEffectCommand(session, {
      subject,
      effectId,
      reasonCode,
      ...(state ? { state } : {})
    })
  );
}
```

- One method per tool, with `@Tool({ name, description, input, output })`, plus `isAvailable`
  when gated, `readOnly: true` when it changes nothing (below), and `hidesResult` when one of its
  results can be hidden from the players (below). Its parameters are the parsed
  input and the call's `SessionContext`. A tool that reads no input names the parameter `_input`;
  a tool that needs no session leaves the second parameter out.
- The input and output schemas are module-level zod constants, because the method's types name
  them: `z.output<typeof xInput>` in, `Promise<z.output<typeof xOutput>>` out.
- A method that does synchronous work wraps it in `promiseTry` (`@storywarden/shared/util`), so a
  thrown error becomes a rejected promise with the same text.
- A tool holds no state and never reads the repositories. It reads `session.turn` only if it
  passes the turn on; the turn comes from the live session's memory.
- A method without `@Tool` is not a tool. Helpers are private methods or module-level functions.
- Schemas several areas share live in `@storywarden/core/mcp` (`common.dto.ts`) or the area's
  `dto/` folder; a schema another area reuses stays exported from the area that owns it.
- A tool that names a runtime subject takes it as `{ kind, id }`, never a bare character id:
  `runtimeSubjectRefInputSchema` (`subject`, `actorSubject`, `owner`) where either kind may be
  named, and `characterSubjectRefInputSchema` where the schema allows only a character
  (`start_rest`'s `subjects`). With the first, the handler's scope check refuses a kind it does not
  serve: `RuntimeSubjectScope` takes both, an owner of items and powers only a character.
- Tool names, descriptions and JSON property names are a contract with the GM model: some keep
  old words (`get_cadence_state`, the `cadence` key) on purpose (design doc 3.2).

## The decorator and the call contract

- `@Tool` (`libs/core/src/mcp/tool.decorator.ts`) records the method on its class's prototype
  when the class is defined, under the kind `SESSION_TOOLS`, whose `toolsOf(instance)` binds the
  recorded methods to the instance and lists them in declaration order, a base class's first.
- **Tool kinds.** A `ToolKind<C>` is one kind of tool: the context `C` its tools take and the
  methods its decorator recorded. `toolDecorator(kind)` builds a kind's decorator, and
  `createToolRegistryOf(kind, providers, options)` a registry of that kind; `@Tool` and
  `createToolRegistry` are the session kind's. Play's host tools are the kind `HOST_TOOLS`
  (`@HostTool`), which take a `HostConnection`. A registry refuses a class with no tools of its
  kind, so a host tool class in `TOOL_PROVIDERS` fails the bootstrap. Members that take the
  context (`invoke`, a registry's `execute` and `bind`) are function-typed properties, so a kind
  or registry cannot be widened to a broader context; keep them so.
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
input alone. It may log that it was called, as `lookup_rules` logs `rules_lookup`,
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
- A GM's read-only call outside a turn opens no implicit turn (design doc 7.6). It still
  runs as a queued turn change, after the calls sent before it; a session that ended refuses it
  with `Session <id> has ended`. Outside a turn, the `rules_lookup` entry carries no turn: that is
  the one tool event allowed to lack one, and only because the tool is read-only.
- The MCP server lists a read-only tool with `annotations: { readOnlyHint: true }`, so a client
  may call it without asking the player. The other annotations stay at their defaults.
- `tool-providers.spec.ts` pins the read-only tools (`readOnlyTools`, 14 of them). `roll_dice`
  is not one: it logs every roll with its seed (`dice_rolled`), so it writes.
  `tool-providers.turn-events.spec.ts` calls each of them outside a turn and checks that no row
  changed but the event log, where only `rules_lookup` is logged, with no turn; a read-only tool
  it does not call fails it.

## Destructive tools

A tool whose write a client should have the player approve, because it can undo a choice the
owner made, says `destructive: true`; today only the owner's policy changes,
`set_campaign_policy` and `activate_campaign_policy`. `ToolOptions`'s type refuses it next to
`readOnly: true`, since MCP's `destructiveHint` means something only for a tool that writes. The
registry keeps the flag (`RegisteredTool.destructive`, `SessionTool.destructive`), and the MCP
server lists the tool with `annotations: { destructiveHint: true }`. A tool that writes and does
not say so carries no annotation, and MCP's default for `destructiveHint` is true: leaving it out
does not mean "not destructive", so the explicit hint marks the tool only for clients that act on
an explicit flag. Do not add `destructiveHint: false` to the other writes; that is an open owner
decision. The annotation is a hint, never a guard: a rule the model must not break, such as "never
lower the kid safety level", lives in the domain and the command (design doc 6.5).

## Hidden results

A tool whose result can be hidden from the players declares `hidesResult`, a predicate over one
result its output schema accepted; the contract and every registry keep it
(`ToolContract.hidesResult`). The check tools hide a result whose roll or target is hidden, by the
rule that stores its event as `gm_hidden` (`CheckVisibility.ofEvent`), so the rule stays in the
domain. The MCP server marks such a result's text content `annotations: { audience: ['assistant']
}`; `structuredContent`, which the MCP SDK requires for a tool with an output schema, takes no
annotations, so the same result also goes out unmarked, and the in-process path ignores the flag. Whether a
client hides the marked text from the player is up to the client (Claude Desktop: SW-135), so the
GM protocol tells the model never to reveal a hidden result either way. Specs: the tool class's
spec, `tool.decorator.spec.ts`, `tool-registry.spec.ts` and `apps/mcp-server/src/server.spec.ts`.

## Order and the registry

- `TOOL_PROVIDERS` (`libs/play/src/application/tool-server/tool-providers.ts`) lists every tool
  class in registration order; inside a class, tools register in method declaration order. That
  order is the order of `tools/list`.
- `PlayModule` provides `ToolRegistries` with a factory that injects the classes in
  `TOOL_PROVIDERS` order, so each comes from its context's module.
- `createToolRegistry(providers, options)` (`libs/core/src/mcp/tool-registry.ts`) takes
  tool-class instances only, refuses an object without `@Tool` methods, checks names are unique
  across all tools, available or not, and keeps the available ones. `registry.bind(session)`
  binds every tool to one session, with an `invoke(rawInput)` contract.

## The two paths: in process and over stdio

Both paths serve the same registry, so the tools, their order and their contract cannot drift:

- **In process**: the live session hands its GM's tools, `GmToolRegistries.forSession(session)`
  over the registry with `turnContextAvailable: true`, to the agent runtime
  (`AgentToolAccess.tools`), the only way the internal GM reaches them; each call is one turn
  change, as an external GM's is. The scripted runtime in specs calls them the same way.
- **Over stdio**: an MCP client starts `node apps/mcp-server/dist/main.js` with no required
  argument (`--data-file` and `--systems-root` are optional). `StdioServer` takes the tools of one
  connection from play's `HostToolRegistries.connect()`: the 31 host tools, then all 57 session
  tools, every one listed from the start. It registers each in order on the MCP SDK's server, a
  read-only one with `readOnlyHint: true` and a destructive one with `destructiveHint: true`, and
  connects the stdio transport. A session tool runs
  through `GmToolRegistries` on the session the connection opened, as the internal GM's tools do,
  so a write outside a turn opens an implicit turn, combat changes work, and
  `record_narrative_influence` is listed.
  Its logger writes to stderr, because stdout carries the protocol.

The repo keeps its own decorator and registry instead of `@nestjs/mcp`, which registers tools by
module scanning (no explicit order, no availability filter) and turns domain errors into
"Internal server error". The `nestjs` skill (`references/cli-and-mcp.md`) has the details.

## Play's host tools

The tools an MCP client's model plays a session with as its GM: before play, `list_systems`,
`list_campaigns`, `create_campaign`, `choose_campaign`, `list_campaign_characters`,
`list_character_templates`, `import_character`, `start_character_draft`,
`answer_character_draft`, `open_session`, `get_play_status` and `end_session_without_wrap_up`
(for an open session the connection cannot open); then the protocol tools
`begin_session_opening`, `record_session_opening`, `fail_session_opening`, `begin_turn`,
`complete_turn`, `fail_turn`, `begin_session_wrap_up`, `record_session_wrap_up` and
`fail_session_wrap_up`, which dispatch play's engine operations (design doc 7.6); the campaign
draft's `get_campaign_draft_brief` and `submit_campaign_draft` (7.8); and the owner's tools, the
TUI's owner commands: `get_owner_audit`, `explain_turn`, `get_campaign_policy`,
`diff_campaign_policy`, `set_campaign_policy`, `activate_campaign_policy`,
`export_first_character` and `reload_first_character`. Design doc 6.5 lists what each dispatches
and which are read-only. They live in `libs/play/src/presenters/mcp/`, with the use cases they
expose.

- Their classes (`HostCampaignTools`, `HostCharacterTools`, `HostSessionTools`,
  `HostOpeningTools`, `HostTurnTools`, `HostWrapUpTools`, `HostCampaignDraftTools`,
  `HostOwnerTools`) are providers of `PlayModule`, listed in `HOST_TOOL_PROVIDERS` in registration
  order, never in `TOOL_PROVIDERS`.
- **The GM's instructions arrive in tool results.** Claude Desktop drops a server's
  `instructions`, so `open_session` returns the protocol (`GM_PROTOCOL`, `gm-protocol.ts`: how to
  drive the session, implicit turns, discarded influences, hidden results), the standing
  instructions (`GetGmSessionBriefQuery`) and the story so far, every time it opens or picks up a
  session. A turn's result carries only the turn id and the context packet: the client keeps the
  chat. The opening's and wrap-up's briefs keep their instructions, which add the module's prompt
  for the step. The server's `instructions` (`HOST_SERVER_INSTRUCTIONS`) only copy the protocol.
  `begin_turn` and `begin_session_opening` end their descriptions with `GM_INSTRUCTIONS_REMINDER`,
  because a new chat may never call `open_session` and a long one may lose its result. A tool
  description or protocol change is a change to what the GM is told: keep them in step.
- A tool whose step ends the session (`record_session_wrap_up`, `fail_session_wrap_up`, and
  `begin_session_wrap_up` when it finds the session ended) calls `connection.dropSession()`, so
  the session tools name `open_session` again.
- A host tool is a `@HostTool` method (`host-tool.decorator.ts`) and takes
  `(input, connection: HostConnection)`; TypeScript refuses another context. `HostConnection` is
  what one client connection plays: the chosen campaign with its character handle
  (`CharacterHandles`, which keeps the draft in progress) and its open session with that
  session's `GmToolRegistries` tools, and every campaign it played before, so choosing one
  again resumes its live session and turn. Read it with `requireCampaign()` and
  `requireSession()`, whose errors name the host tools to call first, and run anything that plays
  the open session through `runInSession(call)`: a call the session refuses because it ended
  elsewhere drops the session and names `open_session`, for session tools, protocol tools,
  character writes and owner calls alike. Run a character write
  through `writeCharacters(tool, write)`, which runs it in a turn of an open session, and an
  owner's read or policy change through `runOwnerCall(call)`, a turn change of the open session
  that opens no turn (`TurnChanges.runWithoutImplicitTurn`): campaigns logs a policy change in no
  turn. Never pass `readOnly: true` to `runToolCall` to avoid a turn for a write. It is a value,
  never a provider.
- `HostToolRegistries.connect()` (provided by a factory in `PlayModule`, which exports it) makes a
  connection and returns its tools: the host tools bound to it, then every session tool, which
  fails with `No session is open: call open_session first.` until the connection opened one. A
  session tool refused because its session ended drops the session and names `open_session`
  (`HostConnection.runInSession`), as every host tool that plays the open session does.
- A tool that dispatches play's turn, opening or wrap-up commands, or opens and chooses sessions,
  belongs here and never in `TOOL_PROVIDERS`: the GM's wrapper runs every tool of
  `TOOL_PROVIDERS` as a queued turn change, and such a tool's command, queued from inside that
  call, would wait for it forever. `host-tool-registries.spec.ts` checks that no host tool goes
  through the wrapper.
- `libs/play/src/presenters/mcp/host-tool-registries.spec.ts` pins the host tools' order and
  their read-only flags; each class has its `host-<area>.tools.spec.ts`, on `openHostConnection()`
  from play's `testing/` (a `PlayModule` context with no AI provider and one connection), or
  `openPlayingHostConnection()` for a connection whose session is open.

## Adding a tool

1. Add a method with `@Tool` to the class of its area, at the place in the class where it should
   register, with module-level input and output schemas. A tool of play's own for an MCP client
   goes to a host tool class instead (above), and its order to `host-tool-registries.spec.ts`. A
   new area is a new `<area>.tools.ts` class in its library's `presenters/mcp/`, a provider of the library's module,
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
  `createToolRegistry([tools], { turnContextAvailable: true }).bind(session)`, the same
  contract the GM gets. `testing.md` lists the helpers.
- To fake one call, spy on the handler's `execute` with `vi.spyOn`, and stub any other method a
  tool could reach with `notStubbed(path)` (`@storywarden/shared/testing`).
- Behaviour belongs in the handler's or the aggregate's spec; a tool spec checks the mapping and
  the contract.
- Each library's module spec injects its tool classes in the consumer and checks the tools each
  lists.
