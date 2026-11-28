# CQRS with `@nestjs/cqrs`

Source: docs.nestjs.com "Recipes > CQRS", and the `nestjs/cqrs` source (`src/aggregate-root.ts`,
`src/mixins/with-aggregate-root.mixin.ts`, `src/event-publisher.ts`, `src/event-bus.ts`,
`src/cqrs.module.ts`), checked 2026-11-27 against `@nestjs/cqrs` 12.1.

## Contents

- In this repo
- Setup
- Commands and command handlers
- Queries and query handlers
- Events and event handlers
- Sagas
- Aggregates: `AggregateRoot`, `apply`, `commit`
- Getting events published: `EventPublisher`
- Event sourcing with a versioned aggregate
- Errors and unhandled exceptions
- Options worth knowing
- Gotchas

## In this repo

Section 7.7 of `docs/architecture/design.md` holds the conventions, and the
`storywarden-architecture` skill summarizes them; both win over this file. The rules that differ
from the generic recipe below:

- `CqrsModule.forRoot()` is imported once per application context, by its root: `PlayModule.forRoot`
  in every runtime context, and `ModuleCheckModule`, which does not import `PlayModule`. Never
  import it in a context module; a context module lists its handlers in `providers` and exports
  none of them.
- A tool injects `CommandBus` or `QueryBus` and returns `bus.execute(new XCommand(session, input))`.
  A pure tool (`roll_dice`) calls the domain directly.
- A command handler may first await reads the write does not depend on (the pinned module's
  data, through its queries or other contexts' services). Then, after the last `await` and in one
  synchronous segment, it loads what the write depends on (the aggregate, any state a rule checks),
  runs the domain rules and writes; then it publishes. Every `await` lets another tool call run,
  because the MCP SDK starts each request of a stdin chunk without waiting, so a load, an `await`
  and a save would lose updates. Two or more writes go in one `TransactionRunner.run` with those
  loads inside; a single write needs none.
  Audit appends stay in the handler, with `session.turn` read at the append.
- A context without state (checks) has no aggregate: stateless domain functions over value
  objects, and `eventBus.publish(event)` after the write. With state: merge the publisher, save,
  then `commit()` after the transaction.
- Events carry ids and plain data, never a `SessionContext` (its `turn` may read a file). No event
  handler until there is work that does not need the transaction. `EventBus.publish` runs a
  handler's synchronous part inline, and a handler that throws never reaches the caller (logged,
  sent to `UnhandledExceptionBus`; the TUI logs nothing). Merge the publisher with
  `mergeObjectContext`, never `@Publishable()` (see below).
- Results that leave the context (tool output, event-log payloads) stay plain data with a stable
  key order, because the `tools/list` snapshot and the golden session pin them; value objects
  carry the rules inside.
- Tests: a library's `testing/` builds the handlers on real buses and calls `init()` (checks'
  `openChecks`); a tool spec spies on the handler's `execute` to see the dispatched command.

## Setup

```ts
@Module({ imports: [CqrsModule.forRoot()] }) // once, in the root module; forRoot() is global
export class AppModule {}
```

`CqrsModule.forRoot(options?)` (and `forRootAsync`) registers `CommandBus`, `QueryBus`,
`EventBus`, `EventPublisher` and `UnhandledExceptionBus` globally. Feature modules then just
list their handlers in `providers`; Nest discovers them by decorator when the application
bootstraps. A handler that is not in some module's `providers` is never registered, and
`execute` fails with a "no handler found" error.

## Commands and command handlers

A command is a plain class. Extending `Command<TResult>` (since `@nestjs/cqrs` 11) ties the
result type to the command, so `commandBus.execute(command)` is typed without generics.
`CommandResult<C>` and `QueryResult<Q>` extract the result type.

```ts
// application/commands/start-encounter.command.ts
export class StartEncounterCommand extends Command<{ encounterId: string }> {
  constructor(
    readonly sessionId: string,
    readonly combatantIds: readonly string[]
  ) {
    super();
  }
}

// application/commands/start-encounter.handler.ts
@CommandHandler(StartEncounterCommand)
export class StartEncounterHandler implements ICommandHandler<StartEncounterCommand> {
  constructor(
    private readonly encounters: EncounterRepository, // a port (abstract class)
    private readonly factory: EncounterFactory,
    private readonly publisher: EventPublisher
  ) {}

  async execute(command: StartEncounterCommand): Promise<{ encounterId: string }> {
    const encounter = this.publisher.mergeObjectContext(
      this.factory.create(command.sessionId, command.combatantIds)
    );
    await this.encounters.save(encounter);
    encounter.commit(); // publishes EncounterStartedEvent
    return { encounterId: encounter.id };
  }
}

// a caller
const { encounterId } = await this.commandBus.execute(new StartEncounterCommand(sessionId, ids));
```

- One handler per command class. `execute` returns a promise.
- `ICommandHandler<TCommand, TResult>` infers the result from `Command<T>`; the second type
  parameter is only for commands that implement `ICommand` without extending `Command`.
- `@CommandHandler(Cmd, { scope: Scope.REQUEST })` makes a request-scoped handler; the bus
  then resolves a fresh instance per command. Pass an `AsyncContext` as the second argument of
  `execute(command, context)`; the handler receives it through `@Inject(REQUEST)`, and sagas
  carry it on with `AsyncContext.of(event)` and `context.attachTo(command)`.

## Queries and query handlers

Same shape, with `Query<TResult>`, `@QueryHandler`, `IQueryHandler` and `QueryBus`:

```ts
export class GetEncounterQuery extends Query<EncounterReadModel> {
  constructor(readonly encounterId: string) {
    super();
  }
}

@QueryHandler(GetEncounterQuery)
export class GetEncounterHandler implements IQueryHandler<GetEncounterQuery> {
  constructor(private readonly encounters: FindEncounterRepository) {}

  async execute(query: GetEncounterQuery): Promise<EncounterReadModel> {
    return this.encounters.findById(query.encounterId);
  }
}
```

A query never changes state and returns a read model, not an aggregate.

## Events and event handlers

```ts
// domain/events/encounter-started.event.ts
export class EncounterStartedEvent {
  constructor(
    readonly encounterId: string,
    readonly combatantIds: readonly string[]
  ) {}
}

// application/event-handlers/encounter-started.handler.ts
@EventsHandler(EncounterStartedEvent) // may list several event classes
export class EncounterStartedHandler implements IEventHandler<EncounterStartedEvent> {
  handle(event: EncounterStartedEvent): void {
    // update a read model, append to the audit log, notify...
  }
}
```

- Any number of handlers per event.
- The default in-memory bus is RxJS-based: `publish` hands the event to every handler and
  returns without awaiting async handlers. A handler's failure does not reach the code that
  published the event (see "Errors"). Event handlers are therefore not part of the command's
  transaction. Work that must succeed or fail with the command belongs in the command handler.
- `eventBus.publish(event)` and `eventBus.publishAll(events)` publish directly, without an
  aggregate.
- Exception filters never see errors thrown in event handlers.

## Sagas

A saga maps a stream of events to commands:

```ts
@Injectable()
export class EncounterSagas {
  @Saga()
  encounterEnded = (events$: Observable<IEvent>): Observable<ICommand> =>
    events$.pipe(
      ofType(EncounterEndedEvent),
      map((event) => new AwardExperienceCommand(event.encounterId))
    );
}
```

Register the class in `providers`; saga providers must be singletons
(`UnsupportedSagaScopeException` otherwise). By default a saga whose stream throws completes
and stops listening (`sagaErrorStrategy: 'complete'`; `'resubscribe'` retries with a backoff
from 100 ms to 30 s and misses events meanwhile). Catch errors per event in an inner
`mergeMap` instead.

## Aggregates: `AggregateRoot`, `apply`, `commit`

```ts
export class Encounter extends AggregateRoot {
  private round = 0;

  constructor(readonly id: string) {
    super();
  }

  advanceRound(): void {
    if (this.ended) throw new EncounterEndedError(this.id); // guard the invariant
    this.apply(new RoundAdvancedEvent(this.id, this.round + 1)); // record the fact
  }

  // Called by apply(), which looks it up by name (`on` + the event's class name). Protected,
  // not private: nothing calls it directly, so a private method fails noUnusedLocals (TS6133).
  protected onRoundAdvancedEvent(event: RoundAdvancedEvent): void {
    this.round = event.round;
  }
}
```

What `AggregateRoot` gives you (12.x):

- `apply(event, options?)`: stores the event as uncommitted (or publishes it at once when
  `autoCommit` is `true`), then calls the handler method `on${event.constructor.name}` if it
  exists. Options: `{ fromHistory: true }` replays without recording;
  `{ skipHandler: true }` records without calling the handler. The older boolean form
  `apply(event, true)` still means "from history". In 12.1.3, `autoCommit` publishes even
  replayed events (the main branch has since changed that), so keep `autoCommit` off for
  event-sourced aggregates.
- `commit(dispatcherContext?)`: publishes the uncommitted events through `publishAll` and
  clears the list at once, without waiting for the publisher. Since 12.1 it returns the
  publisher's result, so a custom async publisher can be awaited:
  `await encounter.commit({ transaction })`.
- `uncommit()`, `getUncommittedEvents()`.
- `loadFromHistory(events)`: replays events with `fromHistory`, so state is rebuilt without
  publishing anything.
- `autoCommit`: when `true`, `apply` publishes immediately. Off by default.
- `getEventHandler(event)` and `getEventName(event)` are protected and can be overridden,
  for example to name handlers by a stable `type` field instead of the class name.
- `WithAggregateRoot(Base)` is a mixin that adds the same behaviour to a class that already
  extends something else.

The aggregate's `publish` / `publishAll` do nothing until an event publisher is merged into
it, so `commit()` on a plain `new Encounter()` silently drops the events.

## Getting events published: `EventPublisher`

- `publisher.mergeObjectContext(aggregate)`: wires one instance to the `EventBus`. Use it in
  the handler right after loading or creating the aggregate (or in the repository or
  factory that returns it).
- `publisher.mergeClassContext(Encounter)`: returns a subclass whose instances are all wired;
  instantiate that subclass.
- Not `@Publishable()` in this repo. It wires the class prototype to the `EventBus` of the first
  `CqrsModule` that bootstraps in the process (`AggregateRootStorage.mergeContext`, which then
  empties its list), and specs and the module example harness create many application contexts
  in one process, so the aggregates would publish on the wrong bus.

The aggregate becomes the "dispatcher context" of the events it publishes, unless
`commit(context)` passes another one. A custom publisher that reads the aggregate from the
dispatcher context (for example to read its version) breaks when a caller passes its own
context.

## Event sourcing with a versioned aggregate

The repo uses event sourcing for combat only; every other aggregate stores its state and
publishes domain events. For an event-sourced aggregate, the stream of events is the state.

The official NestJS course "Architecture & Advanced Patterns" (courses.nestjs.com), whose
`Alarm` aggregate is the model for this repo's aggregates, builds it like this (adapted from a
public course repository; the course declares `id` as a field, here it is a constructor
parameter so it passes `strict`):

```ts
// shared/domain/aggregate-root.ts
const VERSION = Symbol('version');

export abstract class VersionedAggregateRoot extends AggregateRoot {
  private [VERSION] = new Version(0); // Version: a value object { readonly value: number }

  constructor(readonly id: string) {
    super();
  }

  get version(): Version {
    return this[VERSION];
  }

  loadFromHistory(history: SerializableEvent[]): void {
    const domainEvents = history.map((event) => event.data);
    if (domainEvents.length === 0) return;
    super.loadFromHistory(domainEvents);
    this.setVersion(new Version(history[history.length - 1].position));
  }

  private setVersion(version: Version): void {
    this[VERSION] = version;
  }
}

// SerializableEvent<T> = { streamId: string; type: string; position: number; data: SerializedEventPayload<T> }
```

The pieces around it in the course:

- **Event store port**: an abstract class `EventStore` with `persist(...)` and
  `getEventsByStreamId(...)`. Its implementation keeps a unique index on `(streamId, position)`.
- **Publisher**: an `EventStorePublisher implements IEventPublisher` sets
  `this.eventBus.publisher = this` in `onApplicationBootstrap()`. Its
  `publishAll(events, dispatcher)` serializes each event with
  `position: dispatcher.version.value + index + 1` and persists them. A duplicate-key error
  means another writer appended first: the aggregate is stale (optimistic concurrency).
- **Rehydrator**: `AggregateRehydrator.rehydrate(id, AggregateClass)` loads the stream, wires
  the class with `eventPublisher.mergeClassContext(AggregateClass)`, creates the instance and
  calls `loadFromHistory(events)`.
- **Serialization**: events are stored as `type` plus a JSON payload; a registry maps `type`
  back to the event class, because class instances do not survive JSON.
- **Read side**: after persisting, events are pushed to the in-memory handlers
  (`eventBus.subject$.next(event)`), which update the read models.
- The version is not bumped after a commit; the next command loads the aggregate again.

In this repo the event-sourced aggregate is combat's `CombatSession`
(`libs/combat/src/domain/combat-session.ts`, design.md section 7.4): one stream per session, made
of the session's progression records, whose last sequence number is the aggregate's version.
`DrizzleCombatSessionRepository.load` replays the records; `save` appends the new events as
records after the loaded version and writes the projected combat state (the read model) in the
same transaction, instead of a custom publisher. There are no snapshots. One exception to pure
replay: characters' removals of encounter entities write no record, so `load` derives them from
the projected state and replays them last.

## Errors and unhandled exceptions

- A command or query handler that throws rejects the `execute` promise; the caller handles it.
- An event handler or saga that throws does not reject anything. The error is logged and
  published on `UnhandledExceptionBus`, an Observable of `{ exception, cause }`
  (`unhandledExceptionBus.pipe(UnhandledExceptionBus.ofType(MyError))`), unless
  `CqrsModule.forRoot({ rethrowUnhandled: true })` is set.

## Options worth knowing

`CqrsModule.forRoot({ ... })` takes `commandPublisher`, `eventPublisher`, `queryPublisher`,
`unhandledExceptionPublisher` (custom transports, for example to persist every event),
`eventIdProvider`, `rethrowUnhandled` and `sagaErrorStrategy` (`'complete'` or `'resubscribe'`).
A custom `IEventPublisher` can also be set at run time with `eventBus.publisher = ...`.

## Gotchas

- **Class names are load-bearing.** `apply` finds `on<ClassName>` through
  `event.constructor.name`. A bundler that renames classes (minification without `keepNames`)
  silently stops the handlers from running. Keep names, or override `getEventName`.
- **Forgetting to merge the publisher**: `commit()` publishes nothing and raises no error.
- **Saving after `commit()`**: if persistence fails, handlers already reacted to events that
  never happened. Save first, then commit (unless a custom publisher is the persistence).
- **Mutating state outside `on<Event>` methods** in an event-sourced aggregate: the change
  is lost on replay. Every state change goes through an event.
- **Handlers outside `providers`** are never registered.
- **Event handlers are fire-and-forget** with the default bus. Do not rely on them to finish
  before the command returns.
