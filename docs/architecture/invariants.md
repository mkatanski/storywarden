# Architecture Invariants

These are the constraints that should not be broken casually.

The section "Code Layout And Import Boundaries" describes the `src/` layout and the folder rules that `eslint/boundaries.mjs` generated for it. The move to `apps/` and `libs/` (SW-75) retired those rules, and no lint config uses that file. SW-76 replaces them with the target rules in `docs/architecture/nest-nx-target.md`: which project may import which (section 1.4) and the layer rule inside a library (section 1.6). Until then the target rules hold by review.

## Campaign And System Boundaries

- One campaign pins one exact system module version.
- Campaigns do not switch systems mid-stream.
- Existing campaigns must fail if their pinned policy artifact is missing.
- System module roots must stay contained inside `systems/`.
- System-specific code lives in `libs/plugins/<plugin>/` and is registered at wiring time: `libs/game-systems/src/infrastructure/built-in-advancement-providers.ts` assembles the built-in advancement provider registry, and the use-case entry points pass it to module validation and to the derived-state service. Game-systems is the one library that imports a plugin; the other libraries receive the registry and never import a provider, so a module may name only a provider that the registry it is validated against has.

## Prompt And Policy Boundaries

- Prompts are file-backed, not hardcoded as the primary source.
- Prompt resolution order is:
  - campaign override
  - module locale
  - module default locale
- Campaign policy is versioned and file-backed.
- Locale values used in filesystem paths must be validated as safe path segments.

## Story vs Mechanics

- The GM may narrate and improvise.
- The GM may not silently mutate durable mechanics or canon.
- Durable mechanics and state changes must flow through deterministic tools.
- `scene.openThreads` remain ephemeral scene framing.
- Durable narrative state must flow through Epic 7 semantic mutations, not freeform recap text or arbitrary patches.
- Core resolution must not consult narrative tables directly in `v1`; narrative-to-mechanical influence must stay explicit and auditable.

## Rules Retrieval

- Indexed rules must be queried in a pack-scoped way.
- One campaign must not retrieve rules from another system's indexed pack.

## Persistence

- SQLite is the source of truth for session and campaign state.
- Event-log visibility must be durable.
- `/audit` must not depend on a short recent-event window.
- Turn explanations must remain linked to the recorded turn and policy version.
- Each progression record kind has one zod payload schema (`libs/combat/src/domain/progression-record.types.ts`). Records are validated when they are appended and again when they are read back, so a record that does not match its kind fails instead of being coerced.

## Filesystem Safety

- `campaignId`, `sessionId`, `systemModuleId`, `systemModuleVersion`, and locale-derived segments must not be used as raw path fragments without validation or containment.
- Module `examples/` are authoring-only assets and must not affect normal runtime boot. The code structure keeps them out, not a flag: the `module:check` checker and example loading and validation live in `libs/game-systems/src/application/authoring/`, the example runner lives in `libs/play/src/application/module-examples/`, which only specs import, and the module loader (`libs/game-systems/src/infrastructure/system-module.loader.ts`) has no examples section, no option to turn one on, and imports nothing from `application/authoring/`. `module:check` loads the module as runtime boot does, then validates its examples only if the module loaded.

## Testing Discipline

- Bootstrap changes require integration coverage.
- Rules-service changes require leakage and indexing coverage.
- Prompt/policy changes require loader and runtime assembly coverage.
- Audit/event-log changes require durability coverage, not only happy-path parsing.
- Narrative-state changes require packet projection, audit-linkage, and campaign-scoping coverage.
- Module-authoring changes require `module:check` and example-harness coverage, not only loader happy paths. Example validation is tested through the authoring checker (`libs/game-systems/src/application/authoring/module-check.examples.spec.ts`), and `libs/game-systems/src/infrastructure/system-module.loader.authoring.spec.ts` checks that the loader never reads `examples/`.

## Code Layout And Import Boundaries

`src/` is split by kind of code at the top level, and the game logic is grouped by domain under `src/domains/`. ESLint enforces the rules below with `no-restricted-imports` blocks generated in `eslint/boundaries.mjs`; `tests/architecture/boundaries.test.ts` pins the patterns, and `tests/architecture/import-graph.test.ts` fails on any import cycle between top-level folders, domains and plugins.

- Imports inside one top-level folder, or inside one domain, are relative. Everything else uses a `#` alias from `package.json` `imports` (`#domains/cadence/index.js`, `#infra/db/database.js`). Tests import source code only through aliases.
- Code outside a domain imports it only through the domain's `index.ts`, which only re-exports.
- Each folder under `src/plugins/` is one plugin and is listed in `PLUGINS` in `eslint/boundaries.mjs`; `tests/architecture/layout.test.ts` checks this, and that no file sits directly in `src/plugins/`. Code outside a plugin imports it only through the plugin's `index.ts`, and only `use-cases/` imports plugins at all (today only `use-cases/scopes/advancement-providers.ts` does). Inside a plugin, imports are relative; a plugin imports only domain indexes and `shared/`, never another plugin. The import-graph test treats each plugin as its own unit.
- The domain modules of the app, campaign and session scopes are built by the scope classes in `src/use-cases/scopes/` (`AppScope`, `CampaignScope`, `SessionScope`). Opening a scope at run time is application work, so there is no separate composition layer.
- Type-only imports follow the same rules.
- Each folder under `src/apps/` is one app (`tui`, `mcp-server`, `module-check`) and is listed in `APPS` in `eslint/boundaries.mjs`; `tests/architecture/layout.test.ts` checks this. An app's process entry point is its `main.ts` (`main.tsx` for the TUI). Inside an app, imports are relative. An app imports `use-cases/` only through `#use-cases/index.js` (plus `#shared/*`), and never a domain or another app.
- Every top-level folder of `src/` is listed in `LAYER_RULES` and has a `#<folder>/*` alias, and every domain is listed in `DOMAIN_ALLOWLIST`; `tests/architecture/layout.test.ts` checks this, because an unlisted folder would get no rules. Files sit only inside top-level folders, never directly in `src/`.
- The rule checks static `import` and `export … from` declarations. Dynamic `import()` and `import('…')` type queries are not checked; none are used in `src/`.

| Folder         | May import from                                                                 |
| -------------- | ------------------------------------------------------------------------------- |
| `apps/<app>/`  | `use-cases/` (only through `#use-cases/index.js`), `shared/`                    |
| `use-cases/`   | `tools/`, `plugins/` (only through `index.js`), `domains/`, `infra/`, `shared/` |
| `tools/`       | `domains/`, `infra/`, `shared/`                                                 |
| `plugins/<p>/` | `domains/`, `shared/`                                                           |
| `domains/<d>/` | the domains in its allowlist (below), `infra/`, `shared/`                       |
| `infra/`       | `shared/`                                                                       |
| `shared/`      | nothing in `src/`                                                               |

Domains may import only the domains in their allowlist (`DOMAIN_ALLOWLIST` in `eslint/boundaries.mjs`). Adding an edge is a one-line change there and must keep the domain graph acyclic:

| Domain           | May import domains                                      |
| ---------------- | ------------------------------------------------------- |
| `actors`         | `audit`, `rules`                                        |
| `cadence`        | `actors`, `audit`                                       |
| `campaign`       | `actors`, `audit`                                       |
| `game-system`    | `actors`, `cadence`, `narrative`, `resolution`, `rules` |
| `narrative`      | `actors`, `audit`, `campaign`                           |
| `resolution`     | `actors`                                                |
| `rules`, `audit` | none                                                    |
