# File and class naming

Sources: `@nestjs/schematics` 12.0.17 templates, docs.nestjs.com "CLI > Usages", the CQRS
recipe and `kamilmysliwiec/nest-cqrs-example`. Checked 2026-11-27.

The owner decided that this repo uses NestJS file suffixes. The full, closed list for this
repo is in `docs/architecture/nest-nx-target.md`, section 3; the tables below are the framework's
background.

## Rules

- File names are kebab-case: `start-encounter.handler.ts`, not `StartEncounterHandler.ts`.
  The Nest CLI kebab-cases every name it generates.
- A file holds one main class, and its name says the role: `<name>.<role>.ts`.
- The class name repeats the role as a suffix: `start-encounter.handler.ts` holds
  `StartEncounterHandler`; `encounter.repository.ts` holds `EncounterRepository`.
- A test sits next to its file: `<name>.<role>.spec.ts`.
- Domain classes (aggregates, entities, value objects) carry no suffix: `encounter.ts` holds
  `Encounter`. That matches the Nest CLI, whose `class` and `provider` schematics also write
  plain `x.ts`.
- The Nest CLI has no option to change suffixes (`--type` exists only on `resource` and
  `nest new`). Unlike Angular's 2025 style guide, Nest keeps the suffixes.

## Suffixes the Nest CLI generates

| Schematic           | File                                                                      | Class                      |
| ------------------- | ------------------------------------------------------------------------- | -------------------------- |
| `module`            | `x.module.ts`                                                             | `XModule`                  |
| `controller`        | `x.controller.ts`                                                         | `XController`              |
| `service`           | `x.service.ts`                                                            | `XService`                 |
| `guard`             | `x.guard.ts`                                                              | `XGuard`                   |
| `pipe`              | `x.pipe.ts`                                                               | `XPipe`                    |
| `filter`            | `x.filter.ts`                                                             | `XFilter`                  |
| `interceptor`       | `x.interceptor.ts`                                                        | `XInterceptor`             |
| `middleware`        | `x.middleware.ts`                                                         | `XMiddleware`              |
| `decorator`         | `x.decorator.ts`                                                          | `X` (a decorator function) |
| `gateway`           | `x.gateway.ts`                                                            | `XGateway`                 |
| `resolver`          | `x.resolver.ts`                                                           | `XResolver`                |
| `interface`         | `x.interface.ts`                                                          | `X`                        |
| `class`, `provider` | `x.ts`                                                                    | `X`                        |
| `resource`          | adds `dto/create-x.dto.ts`, `dto/update-x.dto.ts`, `entities/x.entity.ts` | `CreateXDto`, ...          |

Other names the docs use: `x.module-definition.ts` for a `ConfigurableModuleBuilder`
definition, `x.e2e-spec.ts` for e2e tests in a `test/` folder.

## CQRS and DDD suffixes

The official CQRS sample and recipe use `kill-dragon.command.ts`, `kill-dragon.handler.ts`,
`hero-killed-dragon.event.ts`, `get-heroes.query.ts`, `heroes-game.saga.ts`. The suffixes the
owner listed for this repo, and the ones that follow from the same scheme:

| File                                                     | Holds                                                     |
| -------------------------------------------------------- | --------------------------------------------------------- |
| `start-encounter.command.ts`                             | `StartEncounterCommand`                                   |
| `get-encounter.query.ts`                                 | `GetEncounterQuery`                                       |
| `start-encounter.handler.ts`                             | `StartEncounterHandler` (command, query or event handler) |
| `encounter-started.event.ts`                             | `EncounterStartedEvent` (past tense)                      |
| `encounter.saga.ts`                                      | `EncounterSagas`                                          |
| `encounter.repository.ts` (in `application/ports/`)      | `EncounterRepository`, the abstract port                  |
| `drizzle-encounter.repository.ts` (in `infrastructure/`) | `DrizzleEncounterRepository`                              |
| `encounter.mapper.ts`                                    | `EncounterMapper` (domain ↔ persistence)                  |
| `encounter.factory.ts`                                   | `EncounterFactory`                                        |
| `encounter.read-model.ts`                                | `EncounterReadModel`                                      |
| `combat.service.ts`                                      | `CombatService` (application facade)                      |
| `combat.tools.ts` (in `presenters/mcp/`)                 | `CombatTools` (MCP tools, the GM's controllers)           |
| `start-encounter.dto.ts`                                 | `StartEncounterDto` / schema                              |
| `combat.module.ts`                                       | `CombatModule`                                            |

The sample groups handlers as `commands/impl/*.command.ts` plus `commands/handlers/*.handler.ts`,
with a `handlers/index.ts` that defines an array of handlers spread into `providers`. In this
repo an `index.ts` only re-exports, so the module lists the handlers in `providers` directly,
and each handler sits next to its command or query (target spec, section 7.1).
