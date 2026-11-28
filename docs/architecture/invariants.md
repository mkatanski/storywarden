# Architecture Invariants

These are the constraints that should not be broken casually.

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

The layout and the import rules are in `CLAUDE.md` ("Layout and Import Rules") and in `docs/architecture/nest-nx-target.md`: the projects and their entry points (section 1.2), which project may import which (section 1.4), and the layer rule inside a library (section 1.6). SW-76 enforces them with Nx tags and a layer rule, and documents the enforced rules here.
