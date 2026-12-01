# Commands, queries and the domain model

How every context in this repo writes through commands, reads through queries, and keeps its rules
in aggregates, entities, value objects and domain functions. Read it before you add or change a
command, query, handler, aggregate, entity, value object, domain event, domain error, or a tool
that dispatches one. `docs/architecture/design.md` section 7 has the reasoning; the `nestjs`
skill's `references/cqrs.md` has the `@nestjs/cqrs` API.

## Contents

- The buses
- Layout and names
- What a tool does
- Commands and queries
- Command handlers: read, one synchronous segment, publish
- Transactions
- Aggregates, entities and value objects
- Domain events and the audit event log
- Errors
- Event-sourced combat
- The model of each context
- Play's flows and the GM turn
- Generated content: a brief and a submission
- Public API and module wiring
- Specs

## The buses

`PlayModule.forRoot` imports `CqrsModule.forRoot()`, once. `PlayModule` is the root of every
runtime application context: the TUI's `TuiModule` and the MCP server's `McpServerModule` import
it, and play's specs and the module example harness create its context directly. module-check
does not run the runtime, so `ModuleCheckModule` imports `CqrsModule.forRoot()` itself.

Never import `CqrsModule` in a context module. A second `forRoot()` builds a second set of buses,
and a handler registered on one is invisible to the other. A context module lists its handlers in
`providers` and exports none of them: `CqrsModule` finds every `@CommandHandler` and
`@QueryHandler` of the application context when it bootstraps. That is also why a testing module
must `await moduleRef.init()` before it dispatches anything.

## Layout and names

```
libs/<context>/src/
  application/
    commands/   start-combat.command.ts, start-combat.handler.ts, combat-changes.ts
    queries/    get-combat-state.query.ts, get-combat-state.handler.ts
    ports/      combat-session.repository.ts, combat-system-source.port.ts
  domain/
    events/         combat-started.event.ts
    read-models/    combat-snapshot.read-model.ts
    value-objects/  dice-expression.ts
    combat-session.ts           an aggregate root
    encounter.ts, combatant.ts  entities inside it
    active-encounter-not-found.error.ts
    combat.types.ts             request and result data
```

- One command or query class per file, its handler next to it in the same folder.
- A helper that several handlers of one folder share sits in that folder, named for what it does,
  without a role suffix: `append-resolution.ts` (checks), `combat-changes.ts` and
  `progression-side-effects.ts` (combat), `collection-changes.ts` and `commit-character-events.ts`
  (characters), `append-narrative-audit.ts`, `append-policy-change.ts`, `read-combat-snapshot.ts`
  and play's `gm-context-sections.ts`, `lifecycle-entries.ts` and `rethrow-after-cleanup.ts`.
- Names: `<Verb><Noun>Command` handled by `<Verb><Noun>Handler` (`ResolveCheckCommand`,
  `ResolveCheckHandler`); a query starts with its verb, mostly `Get` or `List`
  (`GetCombatStateQuery`, `ListCharactersQuery`, `SearchRulesQuery`, `DiffPolicyVersionsQuery`);
  an event is `<Noun><PastVerb>Event` (`CheckResolvedEvent`, `SessionStartedEvent`).
- No `@EventsHandler` and no saga exists: nothing reacts to a domain event in process. The first
  one goes to `application/event-handlers/`, named after its event (`combat-started.handler.ts`).

## What a tool does

A tool class injects `CommandBus` and `QueryBus` and holds no logic. Its schema parses the input;
the method maps the parsed input and the call's `SessionContext` to a command or query and returns
the bus's promise; the registry validates the result against the output schema
(`libs/checks/src/presenters/mcp/checks.tools.ts`):

```ts
@Tool({ name: 'resolve_check', description: '...', input: resolveCheckInput, output: checkResultSchema })
resolveCheck(
  input: z.output<typeof resolveCheckInput>,
  session: SessionContext
): Promise<z.output<typeof checkResultSchema>> {
  return this.commandBus.execute(new ResolveCheckCommand(session, input));
}
```

Every tool class dispatches this way, `DiceTools` too: `roll_dice` draws its seed from the port
`DiceSeeds` and logs the roll, so it dispatches `RollDiceCommand`. A tool needs no `promiseTry`:
the registry awaits the method, so a throw anywhere becomes the call's rejection with the error's
own message. Registration, order and availability are in `mcp-tools.md`.

## Commands and queries

A command extends `Command<TResult>` and a query `Query<TResult>` from `@nestjs/cqrs`, with
readonly constructor fields. The first field is the `SessionContext` (anything that writes to the
session's log) or the `CampaignContext`; then the request, typed as the domain's request type,
which the tool's parsed input already is.

```ts
export class ResolveCheckCommand extends Command<CheckResolutionResult> {
  constructor(
    readonly session: SessionContext,
    readonly request: CheckResolutionRequest
  ) {
    super();
  }
}
```

- Every write is a command; every read that a handler, a tool or another context asks for is a
  query.
- A command or query that has no campaign or session yet takes its input alone
  (`CreateCampaignCommand`, `EnsureCampaignCommand`, `ListCampaignsQuery`,
  `WriteCampaignDraftCommand`); `GetSessionQuery` takes an id. A record of a campaign or session
  is read with its context, which scopes the read: `GetCheckpointQuery(campaign, checkpointId)`.
- A query may be generic when its answer's type follows from a field:
  `GetCheckProfileQuery<K extends CheckProfileKind>` extends `Query<CheckProfileOf<K>>`.
- Commands carry the session and data, never callbacks: `DraftCampaignHandler` runs the draft agent
  and hands its reply to `SubmitCampaignDraftCommand`, which hands the checked draft to
  `WriteCampaignDraftCommand`.

## Command handlers: read, one synchronous segment, publish

`@CommandHandler(X)`, `implements ICommandHandler<X>`. A handler injects, positionally, the buses,
its context's ports, and the ports or exported services of the contexts it reads. In order:

1. **Await what the write does not depend on.** Data no other call changes, such as the pinned
   module's profiles or definitions, through the context's own queries or another context's port
   (`await this.queryBus.execute(new GetCheckProfileQuery(...))`). An agent's answer or a file
   write is awaited here too (`StartCharacterDraftHandler`, `WriteCampaignDraftHandler`).
2. **After the last `await`, in one synchronous segment:** load what the write depends on (the
   aggregate, and any state a rule checks), run the domain rules (an aggregate's method, or a
   domain function such as `resolveCheck(profile, profileArguments, actor, request)`), and write (save the
   aggregate, append the audit entries).
3. **Publish after the write committed:** `aggregate.commit()` on an aggregate merged with
   `EventPublisher.mergeObjectContext`, or `this.eventBus.publish(new CheckResolvedEvent(...))`
   when there is no aggregate. A write that fails publishes nothing.

Why step 2 holds no `await`: the MCP SDK starts every request of a stdin chunk without waiting for
the one before, so at each `await` another tool call can run. A handler that loads an aggregate,
awaits, then saves would overwrite what another call saved in between. node:sqlite runs a
synchronous segment to its end, transaction included, so nothing interleaves it.

- A handler that awaits nothing is not `async`: it returns `promiseTry(() => ...)` from
  `@storywarden/shared/util`. `@typescript-eslint/require-await` rejects an `async` method without
  an `await`, and a throw must still reject the bus's promise.
- Keep the order of the checks. When a request breaks two rules, the error the GM reads must stay
  the same: `ResolveContestHandler` runs `assertNoAutomaticParticipant(request)` before it reads
  the subjects.
- Read `session.turn` at the append, not before, and once per write, so the entry names the turn
  in progress when it is written and every row of the write names the same one. A collaborator that writes in the same transaction gets that one
  read as an argument (`RemoveEncounterEntityHandler` hands it to the `CombatantRemoval` port).

## Transactions

- Two or more writes run in one `this.transactions.run(() => ...)` (`TransactionRunner` from
  `@storywarden/core/database`) that also holds the loads, so they succeed or fail together. The
  work must be synchronous; `persistence.md` has the runner.
- A command whose only write is one statement, or one repository call that owns its transaction,
  needs no runner: checks' resolutions and rules' lookup append one row, and each of audit's turn
  commands is one `DrizzleTurnRepository` call.
- A nested run becomes a savepoint, so a handler may call a repository or another context's
  service that opens its own transaction (characters' `CharacterEffectExpiry` and
  `RecoveryStateService` run inside combat's).
- A file cannot roll back, so it is the last write inside the transaction: a file that cannot be
  written rolls the rows back (`CreateCampaignHandler`, `EnsureCampaignHandler`,
  `DraftPolicyVersionHandler` write a policy file). Design doc section 8 lists the campaigns
  commands' transactions; `campaign-commands.transactions.spec.ts` pins them.

## Aggregates, entities and value objects

The bases are in `@storywarden/shared/domain`:

- `AggregateRoot` (an `id`, on top of `@nestjs/cqrs`'s `AggregateRoot`), for an aggregate that
  stores its state.
- `VersionedAggregateRoot`, for the event-sourced one: `version` is the position of the last
  replayed event, `loadFromHistory` takes `RecordedEvent`s, and `apply` never publishes.
- `Entity`: same class and same id means the same entity. Only its root changes it.
- `ValueObject<T>`: a frozen value, equal by structure.

Rules for aggregates:

- State changes only through `apply(event)` and a `protected on<EventName>(event)` method. The
  bundles keep class names, because `apply` finds `on<EventName>` by the event's class name.
- Every aggregate except `CombatSession` stores its state: a static `restore(...)` builds it from
  rows, and the repository reads its state back (`toData()`, `toRecord()`). Its uncommitted events
  tell the repository what to write: `DrizzleRuntimeSubjectStateRepository` and
  `DrizzleOwnedCollectionRepository` write one statement per event, in order.
- Not every write needs an aggregate. A context without state (checks, rules, audit,
  game-systems, play) has none, and a record written once and never changed (a checkpoint, a canon
  entry) is not one either; their handlers publish with `EventBus.publish`.

Value objects carry one rule each. The constructor is `private`, static factories validate
(`DiceExpression.parse`, `Modifier.of`, `CheckOutcome.judged`, `EffectDuration.parse`), and getters
read the value. A value that crosses a boundary (a tool's output, an event-log payload, a row)
stays plain data, built in a fixed key order (`modifier.toData()`), because tool outputs, payloads
and the `tools/list` contract must stay byte-identical. The plain type a value object wraps keeps a
name of its own: `CheckVisibilityLevel`, `NarrativeRef` for `TypedRef`, the shared kernel's
`PackScopedRef` for characters' `PackRef`.

## Domain events and the audit event log

The audit event log is a product feature (visibility, `/audit`, turn explanations), not an event
bus.

- Audit entries are explicit appends through audit's `EventLogRepository`, in the handler, inside
  its transaction: `append(sessionId, kind, payload, { visibility, turn: session.turn })`. Both
  options are required, so a new handler cannot forget the turn. Write `turn: undefined` only for
  an event that by its nature belongs to no turn (the session's opening and wrap-up, a policy
  change, a campaign draft), and say why in the handler's comment. Every context writes that port,
  and play's handlers do too (`player_input`, `gm_response`, the lifecycle entries). Narrative's
  influence service writes audit's `ExplanationRepository` the same way.
- `/audit` and `/explain-turn` show one owner audit: the structured explanations, and the events
  no explanation covers that are rolls (audit's `ROLL_EVENT_KINDS`, whatever their visibility) or
  non-public (`ownerAuditOf`, `isInOwnerAudit`), of the session and of one turn. An event appended
  with its turn shows in that turn's explanation. A new kind of roll joins `ROLL_EVENT_KINDS`, and
  its appender takes the kind from there, as checks does.
- A domain event lives in `domain/events/` and carries ids and plain data (`sessionId`, the
  result), never a `SessionContext`, whose `turn` may be a getter that reads a file again.
- A domain event never replaces an audit append, and an event handler never writes one.
- `EventBus.publish` runs a handler's synchronous part inside the caller's stack. A handler that
  throws never reaches the caller: `@nestjs/cqrs` sends the error to `UnhandledExceptionBus`, and
  the TUI's context logs nothing. Never put work there whose failure the command must report.
- Merge the publisher per instance with `EventPublisher.mergeObjectContext`, never with
  `@Publishable()`: that decorator binds the class to the bus of the first `CqrsModule` in the
  process, and specs and the example harness create many contexts in one process.
- Work that runs inside another context's open transaction publishes nothing.
  `CharacterEffectExpiry` and `RecoveryStateService` hand the saved states back to combat, whose
  own events record the cause.

## Errors

Domain errors are classes in `domain/`: `<What>Error` in `<what>.error.ts`, with
`override readonly name`. The message is the text the GM reads; tool specs and the golden session
pin those texts, so a refactor keeps them. Several rules of one kind
share a class with a static factory per rule and a `private` constructor
(`InvalidCheckRequestError.automaticContest()`, `NarrativeLifecycleError`). Thrown from a handler,
the error rejects the bus's promise and reaches the GM unchanged.

## Event-sourced combat

`CombatSession` (`libs/combat/src/domain/combat-session.ts`) extends `VersionedAggregateRoot`. Its
stream is the session, not an encounter: progression records are numbered per session, and time,
travel and rest records share that sequence. `Encounter` and `Combatant` are entities; travels and
rests are records inside the root.

- **Events.** One class per progression record kind in `domain/events/` (`combat_started` is
  `CombatStartedEvent`; `turn_started` is `CombatTurnStartedEvent`, because a bare "turn" is the
  GM's turn). The `progression_records` table is the event store: same kinds, payloads, validation
  and sequence. `infrastructure/persistence/progression-event.mapper.ts` maps records to events
  and back. The records are the whole truth of combat: nothing changes combat without one, and
  loading never reads the read model.
- **Load and save.** `DrizzleCombatSessionRepository.load(sessionId)` replays the records.
  `save(combat, turn)` appends the new events through `ProgressionRepository.appendBatch` with
  `afterSequence` set to the version, and updates the projected state tables, the read model, in
  the same transaction, so a tool reads its own writes. A session that moved on since the load
  throws `StaleCombatSessionError` and appends nothing.
- **One change, one transaction.** All fourteen command handlers run their change through
  `CombatChanges.run(session, change)`: the definitions are read first, then one synchronous
  transaction loads the session, calls the aggregate's method, saves it, runs the side effects
  (effect expiry and recovery, through `ProgressionSideEffects`, an application service because it
  calls characters), appends `progression_committed` and reads the snapshot; the events are
  published after the commit. A change outside a GM turn is refused. Side effects are not a saga:
  sagas run asynchronously and cannot share the transaction.
- **Removing an encounter entity.** Characters' `RemoveEncounterEntityCommand` takes the entity's
  combatants out through its `CombatantRemoval` port, which combat's `CombatantRemover` serves
  inside characters' transaction: it loads the call's session, calls
  `CombatSession.detachSubjectCombatants`, which detaches the subject from every encounter of the
  session, ended ones too, and saves one `CombatantsDetachedEvent` per encounter as a
  `combatants_detached` record (the combatant ids, and whether the active place was emptied) of
  the turn the handler read once and passed in, never `session.turn`. Outside a turn it refuses
  only when it would detach someone, and then writes nothing. It appends no
  `progression_committed` entry (characters logs `encounter_entity_removed`) and publishes nothing.

## The model of each context

- **checks**: no aggregate. Stateless rules (`check-resolution.ts`, `participant-resolution.ts`)
  over the value objects `DiceExpression`, `Modifier`, `CheckOutcome` and `CheckVisibility`. The
  domain rolls from a seed it is handed (`DrawSeed`); the handlers draw it from `DiceSeeds`.
- **combat**: `CombatSession` with the entities `Encounter` and `Combatant`, event-sourced; the
  projected state is the read model in `domain/read-models/`.
- **characters**: `RuntimeSubjectState` (entities `SubjectResource`, `AppliedEffect`), one per
  subject; `Character`; `OwnedCollection` (entity `OwnedItem`), one per character;
  `EncounterEntity`. Value objects `ResourcePool`, `ResourceAmount`, `ReasonCode`,
  `EffectDuration`, `ExpiryContext`, `ExpiryTargets`, `RecoveryContext`, `RuntimeSubject`,
  `ItemLocation` and `PackRef`; the creation rules are `CharacterCreation`.
- **campaigns**: `Campaign` (entity `PolicyVersion`, one active) and `Session` (its lifecycle, which
  ends once); value objects `Scene` and `Recap`. Checkpoints and canon entries are records.
- **narrative**: `RelationshipState`, `NarrativeConsequence` and `NarrativeThread`, on the base
  `NarrativeState`, which guards promotion and the lifecycle; `RegisteredNarrativeRef`. Value
  object `TypedRef`; the domain service `NarrativeKindCatalog` holds a pinned module's kinds.
- **rules, audit, game-systems**: no aggregate. Only pack indexing writes a pack; turns are rows
  behind `TurnRepository`; game-systems answers three queries over the registry, with the value
  object `ModuleRef`.

Why the characters boundaries fall where they do: resources and effects belong to a subject,
which is a character or an encounter entity, and their rules span one subject (an exclusive slot,
a recovery that changes resources and then removes effects). A sheet reload and a spend never need
each other's invariants, so `RuntimeSubjectState` is not part of `Character`, and neither is
`OwnedCollection`; the reload command changes both in one transaction. Reconciliation is
`RuntimeSubjectState.reconcile(definitions, sheet, trigger)`, which
`CharacterStateProjectionService.project` runs inside the caller's transaction and hands back for
the caller to commit. A system rule for an aggregate that only a plugin knows reaches it as a
domain interface passed to the method that needs it: `OwnedCollection.moveItem`, `preparePower`
and `reconcile` take the module's `OwnedCollectionRules`, which judge one change next to the rest
of the collection and answer why they refuse it, and the aggregate throws or reconciles.

## Play's flows and the GM turn

Play stores no state, so it has no aggregate and publishes no events. Its commands are the flows it
orchestrates across the contexts: `OpenLiveSessionCommand`, `DraftCampaignCommand`, and the GM's
turn, opening and wrap-up (below); its queries are `ExplainTurnQuery`, `GetRuntimeResourcesQuery`,
`GetTurnContextQuery`, `GetLifecycleContextQuery`, `GetGmSessionBriefQuery` and
`GetOpeningKindQuery`. Where play would only
forward, the facade dispatches the context's own command or query (`CreateCampaignCommand`,
`StartSessionCommand`, `ListCampaignsQuery`, `ListInstalledSystemsQuery`, `GetOwnerAuditQuery`).

**Every GM drives the same operations** (design doc 7.6): a brief, then a command that records
the narration.

- Turn: `BeginGmTurnCommand(session, input)` returns `{ turn, brief }` (starts the turn, logs
  `player_input`, makes it the session's turn); `CompleteGmTurnCommand(session, narration)`
  (`gm_response`, `RecordGmResponseCommand`, `FinalizeNarrativeInfluencesCommand`,
  `UpdateRecapCommand`, `CompleteTurnCommand`; a failure fails the turn);
  `FailGmTurnCommand(session, turnId?)`.
- Opening: `BeginSessionOpeningCommand` returns the brief and begins the step,
  `RecordSessionOpeningCommand` records it with the begun kind, `FailSessionOpeningCommand` fails
  it. Wrap-up: `BeginSessionWrapUpCommand` returns the brief, `already_ended`, or
  `wrap_up_failed` with the session ended when its brief cannot be built;
  `RecordSessionWrapUpCommand` records it and ends the session, `FailSessionWrapUpCommand` fails
  it and ends the session all the same.
- `OpenImplicitTurnCommand(session, tool)`: an implicit turn for a GM's call of a tool that
  writes outside a turn, an external GM's or the internal GM's during the opening or wrap-up,
  dispatched only inside that call's turn change (`TurnChanges.runToolCall`); a read-only call
  outside a turn opens none.
- One builder makes the brief, `live-session/gm/gm-brief.ts` (`GmBrief`: kind, instructions,
  context packet, locale, request); the internal GM renders it with `renderGmInput`. An external
  GM that keeps its own chat takes the session up once with `GetGmSessionBriefQuery`
  (`GmSessionBrief`: the standing instructions every turn's brief carries, the locale, the recap
  and the recent dialogue), so the MCP host tools hand each turn only the brief's context packet.

`PlayTurnHandler`, `NarrateOpeningHandler` and `WrapUpSessionHandler` are the internal GM's
compositions: begin, the GM's run on the brief, record. They are handlers, not sagas, because the
steps run in order and a failure reaches the caller. The GM's run is no turn change: its tools
(`GmToolRegistries`, the same an external GM gets) queue each call as one, in the begun turn or,
for a write during the opening or wrap-up, an implicit turn that the record or failure ends. A
new client never copies a step: it dispatches the operations, or a composition when it runs the
internal GM. The MCP server's host tools (`presenters/mcp/host-turn.tools.ts`,
`host-opening.tools.ts`, `host-wrap-up.tools.ts`) are such a client: each dispatches one operation
for the client's model.

**What a live session has in progress**, its turn and the begun step of its opening or wrap-up,
lives in `LiveSessionRuntimes`, keyed by the `SessionContext` value that `OpenLiveSessionCommand`
returns, next to the session's internal GM (none with `gm: 'external'`). Every command of the live
session carries that value, and its `turn` reads the runtime. The key is the value's identity: a
copy (`{ ...session }`) rejects with `No live session is open for session <id>`. The rules are in
play's `domain/` (`session-progress.ts`, `active-turn.ts`, `lifecycle-step.ts`; `GmTurnError`,
`LifecycleStepError`, `SessionEndedError`). Anything that changes what is in progress runs
through `TurnChanges` (`live-session/turn-changes.ts`), which queues it on the session's runtime so
no two changes interleave across their awaits: `beginning` for a begin, `endingStep` for a record
or failure, `runToolCall` for a GM's tool call, which is one change from its implicit
turn to its last write (a read-only call outside a turn opens no turn, but still queues), and
`runWithoutImplicitTurn` for a change that holds nothing a turn holds, such as the owner's policy
change, which campaigns logs in no turn. Do not
set the turn or the step outside a turn change, and never queue a turn change from inside one:
both would wait forever.

What a process leaves in progress when it stops stays in the database: a turn `in_progress`, a
`session_opening_started` or `session_wrap_up_started` with no end. `OpenLiveSessionCommand`
dispatches `CloseAbandonedProgressCommand`, which closes them at a session's first open in the
application context (`LiveSessionRuntimes.closeAbandonedProgressOnce`): audit's
`AbandonTurnsInProgressCommand` fails each turn and logs `turn_abandoned` in it, the turns without
a GM response discard their pending influences, and play logs `session_opening_abandoned` or
`session_wrap_up_abandoned` for a step the log leaves begun, which keeps the session open. A later
open in the same context closes nothing, so it never ends what a live session of that context has
in progress (design doc 7.6). The event log refuses any other event into a turn that is not in
progress, or whose session ended (`TurnEndedError`, and the handler's transaction rolls back);
only `turn_abandoned` and the drain's `narrative_influence_recorded` pass `settlesFailedTurn`,
which lets them into a failed turn. A new write that closes what an earlier process left passes it
too; no other write does.

The campaign studio's brief and submission, `GetCampaignDraftBriefQuery` and
`SubmitCampaignDraftCommand`, are play's too; `DraftCampaignCommand` composes them with the draft
agent (next section).

## Generated content: a brief and a submission

Content a model writes for the engine is asked for with a query and taken back with a command, so
the studio's own agent and an MCP client's model go through the same checks and writes. Campaign
drafts are the worked example (`libs/play/src/application/studio/`, design doc 7.8); new generated
content, such as character suggestions, follows the same shape:

1. **One zod schema** is the contract. Checks JSON Schema cannot express (a blank title) are
   refinements on it, with a message: `z.toJSONSchema` leaves them out, `safeParse` applies them.
   A campaign draft's schema is a constant (`campaignDraftSchema`). Content that depends on the
   campaign (a character suggestion's fields from the pinned module's character schema, its step
   from the module's creation steps) gets its schema from one function of the campaign that both
   handlers call; the submit handler builds it from its own campaign and never takes one from the
   client.
2. **A brief query** (`GetCampaignDraftBriefQuery`) returns the instructions and the content's JSON
   Schema (`z.toJSONSchema(schema, { target: 'draft-07' })`), refuses a blank request, and calls
   no model.
3. **A submit command** (`SubmitCampaignDraftCommand`) takes the content as `unknown`, refuses a
   blank request, checks the content with the schema, derives what the engine needs (the slug),
   writes and appends the audit entry. A submission that fails the check writes nothing and fails
   with one error whose message the owner reads (`NoCampaignDraftError`), the zod error as its
   `cause`.
4. **The internal command composes them** (`DraftCampaignHandler`): the brief, then
   `AgentRuntime.generate({ input: brief.instructions, output: schema })`, then the submit command.
   `generate` rejects with `StructuredOutputError` (`@storywarden/core/ai`) when the model replied
   without a usable output; key on that class only, never on `SyntaxError` or `z.ZodError`, and let
   every other error through. The composing command decides what such a generation means: the
   draft's one error for a campaign draft, a fallback and a note to the player for a character
   suggestion.
5. **Clients dispatch the query and the command**; none checks the content itself. The MCP tool's
   input shape is its own choice, but a client's model needs the reason a submission failed: the
   tool returns the cause's issues (as `formatParseError` formats them), the owner keeps the one
   message.

Specs: the schema and the derivation as a plain spec (`campaign-draft.spec.ts`), the brief
(`campaign-draft-brief.spec.ts`), the agent on the scripted runtime with a reply that is not JSON
(`rawReply('...')` from `@storywarden/core/testing`) and with a runtime failure that must pass
through, and each handler on real buses, checking that a refused request or submission writes,
logs and calls nothing.

## Public API and module wiring

- `index.ts` exports the commands and queries other projects dispatch and the events other
  projects handle. Handlers, value objects and errors stay inside the library.
- The context module provides its handlers, its collaborators and its tool classes, binds its
  ports, and exports only what other modules inject: the tool classes and the ports (see
  `modules-and-ports.md`).

## Specs

- Value objects and domain functions: plain specs through the factories, no Nest. Aggregates:
  given a state or a history, when a method, then the uncommitted events and the state (combat's
  `combat-session.*.spec.ts` with `givenHistory(...)` from its `testing/`).
- Each library's `testing/` opens its handlers on real buses: `openChecks`, `openCombat`,
  `openCharacters` and `openCharactersSpec`, `openCampaigns`, `openNarrative`, `openRules`,
  `openAudit`, `openGameSystems`, and play's `openLiveSessionContext`. Each calls
  `Test.createTestingModule` with `CqrsModule.forRoot()`, the handlers and fakes or static adapters
  for the ports, then `init()`, subscribes to `EventBus` to collect `published`, and has a
  `close*` for `afterEach`.
- A handler spec dispatches through the bus or calls `moduleRef.get(XHandler).execute(command)`,
  and checks the result, the audit entries with their metadata, the published events, and that a
  refused command writes, logs and publishes nothing.
- A tool spec spies on the handler, `vi.spyOn(moduleRef.get(XHandler), 'execute')`, and checks
  the dispatched command with `toHaveBeenCalledWith(new XCommand(...))`. The bus looks `execute`
  up at each call, so the spy sees it.
- A module spec imports `CqrsModule.forRoot()` next to the module and calls `init()`.
- `testing.md` lists every helper.
