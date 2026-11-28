# DDD layers inside a NestJS feature

NestJS does not prescribe a folder structure. This file describes the layered feature layout
the repo uses: one feature (bounded context) per Nx library, with DDD layers inside.
`docs/architecture/design.md` (sections 1.6 and 3.1) fixes the folder and suffix list for this
repo; where it differs, that document wins.

## Contents

- The layers and the dependency rule
- Folder layout
- What goes where
- Wiring the layers: the module and the infrastructure module
- Request flow
- Common mistakes

## The layers and the dependency rule

| Layer             | Holds                                                                             | May import                                                                |
| ----------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `domain/`         | aggregates, entities, value objects, domain events, factories, read models        | the shared domain bases and `@nestjs/cqrs` base classes; nothing with I/O |
| `application/`    | commands, queries, their handlers, event handlers, sagas, ports, app services     | `domain/`                                                                 |
| `infrastructure/` | port implementations: persistence (Drizzle), file loaders, adapters to outside    | `application/` (the ports it implements), `domain/`                       |
| `presenters/`     | the entry points: MCP tools for the GM, CLI commands, controllers, and their DTOs | `application/`                                                            |

Dependencies point inwards: presenters → application → domain, and infrastructure → application
and domain. The domain never imports from application, infrastructure or presenters. Nothing
outside the feature imports its internals; other code goes through the feature's `index.ts`.
With Nx, `@nx/enforce-module-boundaries` enforces the boundaries between libraries; the layers
inside one library need their own lint rule, which this repo generates in `eslint/layers.mjs`
(see the `nx` skill).

## Folder layout

```
libs/combat/src/
  application/
    commands/          start-encounter.command.ts, start-encounter.handler.ts
    queries/           get-encounter.query.ts, get-encounter.handler.ts
    event-handlers/    encounter-started.handler.ts
    sagas/             encounter.saga.ts
    ports/             encounter.repository.ts (an abstract class)
    combat.service.ts  (the facade the presenters call)
  domain/
    events/            encounter-started.event.ts
    factories/         encounter.factory.ts
    read-models/       encounter.read-model.ts
    value-objects/     initiative.ts
    encounter.ts       (the aggregate root)
    combatant.ts       (an entity inside it)
  infrastructure/
    persistence/
      drizzle/         schema, drizzle-encounter.repository.ts, encounter.mapper.ts
      in-memory/       in-memory-encounter.repository.ts (for tests)
    combat-infrastructure.module.ts
  presenters/
    mcp/
      dto/             start-encounter.dto.ts
      combat.tools.ts
  combat.module.ts     (the context's Nest module)
  index.ts             (re-exports only: the module and what other contexts may use)
```

Two common variants: handlers in a `handlers/` folder (the official CQRS sample uses
`commands/impl/` plus `commands/handlers/`), and the module inside `application/` (the NestJS
course puts it at `application/<feature>.module.ts`). This repo keeps handlers next to their
command or query and the module at the library root (`docs/architecture/design.md`, sections 1.1 and 7.1).

## What goes where

**Aggregate root** (`domain/<name>.ts`): a class that extends `AggregateRoot` (or the repo's
`VersionedAggregateRoot`, see `cqrs.md`). It guards its invariants in methods named after
domain actions (`encounter.advanceTurn()`), and records what happened with
`this.apply(new TurnAdvancedEvent(...))`. No public setters. It holds entities and value
objects; other aggregates are referenced by id only.

**Entity** (`domain/<name>.ts`): has an identity and a life cycle inside an aggregate. Changed
only through the aggregate root.

**Value object** (`domain/value-objects/<name>.ts`): immutable, compared by value, validates
itself in its constructor or a static `create`. Examples: `Initiative`, `HitPoints`, `DiceExpression`.

**Domain event** (`domain/events/<name>.event.ts`): a plain class named in the past tense
(`EncounterStartedEvent`) that carries the data of the fact. Implements `IEvent` from
`@nestjs/cqrs` or extends nothing. No behaviour.

**Factory** (`domain/factories/<name>.factory.ts`): builds a new aggregate with generated ids
and its creation event, so handlers do not repeat creation logic. It may be `@Injectable()`.

**Read model** (`domain/read-models/<name>.read-model.ts`): a plain class shaped for a query
answer. Queries return read models, never aggregates.

**Command / query** (`application/commands/<name>.command.ts`,
`application/queries/<name>.query.ts`): plain classes with readonly constructor fields; in the
current `@nestjs/cqrs` they extend `Command<TResult>` / `Query<TResult>` so `execute()` returns
the right type (see `cqrs.md`).

**Handler** (`*.handler.ts`): one class per command, query or event, decorated with
`@CommandHandler`, `@QueryHandler` or `@EventsHandler`. A command handler loads the
aggregate through a port, calls one domain method, saves, and commits the events. A query
handler reads through a read-side port and returns a read model.

**Port** (`application/ports/<name>.repository.ts` or `<name>.port.ts`): an `abstract class`,
so it can be an injection token (see `modules-and-di.md`). Repositories for aggregates, and
read-side ports for read models.

**Application service** (`application/<feature>.service.ts`): the facade the presenters call.
It turns a request into a command or query and dispatches it with `CommandBus` / `QueryBus`.
Keeps presenters free of bus details.

**Infrastructure** (`infrastructure/`): implementations of the ports. A persistence mapper
(`*.mapper.ts`) converts between the domain object and the row; the domain never sees the row
type. Loaders (YAML, files), clients and other adapters also live here.

**Presenters** (`presenters/<kind>/`): the entry points. In this repo the GM's MCP tools are the
controllers (`presenters/mcp/<context>.tools.ts`); DTOs (`dto/*.dto.ts`) are the input and
output schemas. A presenter validates the input, calls the application service, and maps the
result to the output DTO. No domain logic.

## Wiring the layers

One pattern keeps the application module independent of a concrete persistence: the
application module takes its infrastructure as a parameter, and the infrastructure module
binds each port to an implementation.

```ts
// combat.module.ts
@Module({
  providers: [CombatService, StartEncounterHandler, GetEncounterHandler, EncounterFactory]
})
export class CombatModule {
  static withInfrastructure(infrastructure: Type | DynamicModule): DynamicModule {
    return { module: CombatModule, imports: [infrastructure] };
  }
}

// infrastructure/combat-infrastructure.module.ts
@Module({})
export class CombatInfrastructureModule {
  static use(driver: 'drizzle' | 'in-memory'): DynamicModule {
    const persistence =
      driver === 'drizzle' ? DrizzleCombatPersistenceModule : InMemoryCombatPersistenceModule;
    return { module: CombatInfrastructureModule, imports: [persistence], exports: [persistence] };
  }
}

// infrastructure/persistence/drizzle/drizzle-combat-persistence.module.ts
@Module({
  providers: [{ provide: EncounterRepository, useClass: DrizzleEncounterRepository }],
  exports: [EncounterRepository]
})
export class DrizzleCombatPersistenceModule {}
```

The app module then imports `CombatModule.withInfrastructure(CombatInfrastructureModule.use('drizzle'))`,
and a test imports the in-memory variant. A simpler alternative is a plain `@Module` that lists
the `{ provide: Port, useClass: Impl }` binding directly. This repo uses the plain module, because
each port has one persistence and specs override providers (`docs/architecture/design.md`, section 4.1).

## Request flow

```
MCP tool call
  → presenters/mcp/combat.tools.ts         validates the DTO
  → application/combat.service.ts          new StartEncounterCommand(...) → commandBus.execute()
  → application/commands/start-encounter.handler.ts
       factory.create(...) or repository.findById(...)
       aggregate.start(...)                 applies EncounterStartedEvent
       repository.save(aggregate)
       aggregate.commit()                   publishes the events on the EventBus
  → event handlers / sagas                  update read models, dispatch follow-up commands
```

## Common mistakes

- Putting `@Injectable()` services with I/O in `domain/`. The domain is pure; I/O sits behind a port.
- Returning an aggregate from a query handler. Return a read model.
- Exposing the persistence row type outside `infrastructure/`. Map it.
- Calling a repository from a presenter. Go through the application layer.
- Forgetting `commit()` (or `mergeObjectContext`) after saving, so no event reaches the
  handlers. See `cqrs.md`.
- Using a TypeScript `interface` as a port: it has no runtime value and cannot be a token.
