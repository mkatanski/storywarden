// Generates docs/architecture/nest-nx-file-map.csv: one row per file under src/ and tests/, with
// the path the phase 1 move gives it. docs/architecture/nest-nx-target.md explains the rules.
//
//   node tools/nest-nx-file-map.mjs           writes the CSV
//   node tools/nest-nx-file-map.mjs --check   fails unless the CSV is complete, valid and current
//   node tools/nest-nx-file-map.mjs --report  prints the project edges and layer imports the map
//                                             implies, checked against the target rules
//
// Run it from the repo root. The move PR (SW-75) deletes this script after the move.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const CSV_PATH = 'docs/architecture/nest-nx-file-map.csv';

function print(line) {
  process.stdout.write(`${line}\n`);
}

function printError(line) {
  process.stderr.write(`${line}\n`);
}

// ---------------------------------------------------------------------------------------------
// Source rules. Each rule maps a folder of src/ to a folder of the new layout. Its table maps a
// path relative to the old folder (a file, or a folder ending in "/") to a path relative to the
// new folder; the longest matching key wins. A path no key matches keeps its relative path.
// `null` deletes the file in phase 1 (only files that just re-export, see NOTES).
// ---------------------------------------------------------------------------------------------

const SOURCE_RULES = [
  { from: 'src/apps/tui/', to: 'apps/tui/src/', table: {} },
  { from: 'src/apps/mcp-server/', to: 'apps/mcp-server/src/', table: {} },
  { from: 'src/apps/module-check/', to: 'apps/module-check/src/', table: {} },

  { from: 'src/shared/visibility.ts', to: 'libs/shared/src/domain/visibility.ts', table: {} },
  { from: 'src/shared/', to: 'libs/shared/src/util/', table: {} },

  {
    from: 'src/infra/config/',
    to: 'libs/core/src/config/',
    table: { 'types.ts': 'app-config.types.ts' }
  },
  { from: 'src/infra/db/', to: 'libs/core/src/database/', table: {} },
  { from: 'src/infra/filesystem/', to: 'libs/core/src/filesystem/', table: {} },
  {
    from: 'src/infra/ai/',
    to: 'libs/core/src/ai/',
    table: { 'runtime.ts': 'agent-runtime.port.ts', 'config.ts': 'ai-config.ts' }
  },

  {
    from: 'src/domains/audit/',
    to: 'libs/audit/src/',
    table: {
      'audit-module.ts': 'audit.module.ts',
      'event-log.ts': 'infrastructure/persistence/sqlite-event-log.repository.ts',
      'explain-turn.ts': 'domain/turn-explanation-dossier.ts',
      'explanation-repository.ts': 'infrastructure/persistence/sqlite-explanation.repository.ts',
      'explanation-repository/': 'infrastructure/persistence/sqlite-explanation-repository/',
      'turn-audit.ts': 'domain/owner-audit.ts',
      'turn-repository.ts': 'infrastructure/persistence/sqlite-turn.repository.ts',
      'turn-repository/': 'infrastructure/persistence/sqlite-turn-repository/',
      'types.ts': 'domain/audit.types.ts'
    }
  },
  {
    from: 'src/domains/rules/',
    to: 'libs/rules/src/',
    table: {
      'definition-loader.ts': 'infrastructure/compendium.loader.ts',
      'ports.ts': 'application/ports/rules-system-source.port.ts',
      'rules-module.ts': 'rules.module.ts',
      'rules-pack.ts': 'application/rules-pack.ts',
      'rules-service.ts': 'infrastructure/persistence/sqlite-rules.repository.ts',
      'rules-service/': 'infrastructure/persistence/sqlite-rules-repository/',
      'types.ts': 'domain/rules.types.ts'
    }
  },
  {
    from: 'src/domains/actors/',
    to: 'libs/characters/src/',
    table: {
      'actors-module.ts': 'characters.module.ts',
      'actors-campaign-module.ts': 'characters-campaign.module.ts',
      'actors-session-module.ts': 'characters-session.module.ts',
      'ports.ts': 'application/ports/characters.ports.ts',
      'runtime-subject.ts': '../../shared/src/domain/runtime-subject.ts',
      'runtime-subject-sheets.ts': 'application/runtime-subject-sheets.ts',

      'advancement/character-derived-state-repository.ts':
        'infrastructure/persistence/sqlite-character-derived-state.repository.ts',
      'advancement/provider-registry.ts': 'application/advancement/provider-registry.ts',
      'advancement/runtime-repair.ts': 'application/advancement/runtime-repair.ts',
      'advancement/service.ts': 'application/advancement/advancement-derived-state.service.ts',
      'advancement/types.ts': 'domain/advancement.types.ts',

      'characters/character-repository.ts':
        'infrastructure/persistence/sqlite-character.repository.ts',
      'characters/character-repository/': 'infrastructure/persistence/sqlite-character-repository/',
      'characters/character-scope.ts': 'application/characters/character-scope.ts',
      'characters/creation-errors.ts': 'domain/creation-step-has-no-options.error.ts',
      'characters/creation-service.ts': 'application/characters/character-creation.service.ts',
      'characters/creation-types.ts': 'domain/character-creation.types.ts',
      'characters/files.ts': 'infrastructure/character-files.ts',
      'characters/schema-validator.ts': 'infrastructure/character-schema-validator.ts',
      'characters/scope.ts': 'domain/scope-coordinates.ts',
      'characters/service.ts': 'application/characters/character.service.ts',
      'characters/service/': 'application/characters/character-service/',
      'characters/summary.ts': 'domain/character-summary.ts',
      'characters/types.ts': 'domain/character.types.ts',

      'encounter-entities/compendium-blueprints.ts':
        'application/encounter-entities/compendium-blueprints.ts',
      'encounter-entities/encounter-entity-repository.ts':
        'infrastructure/persistence/sqlite-encounter-entity.repository.ts',
      'encounter-entities/service.ts':
        'application/encounter-entities/entity-instantiation.service.ts',
      'encounter-entities/types.ts': 'domain/encounter-entity.types.ts',

      'owned-collections/collection-legality.ts':
        'application/owned-collections/owned-collection-legality.ts',
      'owned-collections/granted-powers.ts':
        'application/owned-collections/advancement-granted-powers.ts',
      'owned-collections/owned-item-repository.ts':
        'infrastructure/persistence/sqlite-owned-item.repository.ts',
      'owned-collections/prepared-power-repository.ts':
        'infrastructure/persistence/sqlite-prepared-power.repository.ts',
      'owned-collections/service.ts':
        'application/owned-collections/owned-runtime-collections.service.ts',
      'owned-collections/types.ts': 'domain/owned-collection.types.ts',

      'state/character-effect-expiry.ts': 'application/state/character-effect-expiry.ts',
      'state/character-reconciliation-recorder.ts':
        'application/state/character-reconciliation-recorder.ts',
      'state/definition-loader.ts': 'infrastructure/character-state-definitions.loader.ts',
      'state/effect-state-service.ts': 'application/state/effect-state.service.ts',
      'state/effect-state-service/': 'application/state/effect-state-service/',
      'state/projection-service.ts': 'application/state/character-state-projection.service.ts',
      'state/recovery-service.ts': 'application/state/recovery-state.service.ts',
      'state/resource-state-service.ts': 'application/state/resource-state.service.ts',
      'state/runtime-subject-effect-repository.ts':
        'infrastructure/persistence/sqlite-runtime-subject-effect.repository.ts',
      'state/runtime-subject-resource-repository.ts':
        'infrastructure/persistence/sqlite-runtime-subject-resource.repository.ts',
      'state/types.ts': 'domain/character-state.types.ts'
    }
  },
  {
    from: 'src/domains/cadence/',
    to: 'libs/combat/src/',
    table: {
      'cadence-module.ts': 'combat.module.ts',
      'cadence-session-module.ts': 'combat-session.module.ts',
      'cadence-state-repository.ts': 'infrastructure/persistence/sqlite-combat-state.repository.ts',
      'cadence-state-repository/': 'infrastructure/persistence/sqlite-combat-state-repository/',
      'combatant-remover.ts': 'application/combatant-remover.ts',
      'definition-loader.ts': 'infrastructure/combat-definitions.loader.ts',
      'definitions.ts': 'domain/combat-definitions.ts',
      'ports.ts': 'application/ports/combat-system-source.port.ts',
      'progression-records.ts': 'domain/progression-record.types.ts',
      'progression-repository.ts': 'infrastructure/persistence/sqlite-progression.repository.ts',
      'projector.ts': 'application/combat-projector.ts',
      'projector/': 'application/combat-projector/',
      'service.ts': 'application/combat.service.ts',
      'service/': 'application/combat-service/',
      'types.ts': 'domain/combat.types.ts'
    }
  },
  {
    from: 'src/domains/resolution/',
    to: 'libs/checks/src/',
    table: {
      'dice.ts': 'domain/dice.ts',
      'evaluator.ts': 'domain/summed-value-evaluator.ts',
      'ports.ts': 'application/ports/checks-system-source.port.ts',
      'profile-loader.ts': 'infrastructure/check-profiles.loader.ts',
      'random.ts': 'domain/seeded-random.ts',
      'resolution-campaign-module.ts': 'checks.module.ts',
      'service.ts': 'application/checks.service.ts',
      'service/': 'application/checks-service/',
      'types.ts': 'domain/check.types.ts'
    }
  },
  {
    from: 'src/domains/campaign/',
    to: 'libs/campaigns/src/',
    table: {
      'campaign-files.ts': 'infrastructure/campaign-files.ts',
      'campaign-module.ts': 'campaigns.module.ts',
      'campaign-repository.ts': 'infrastructure/persistence/sqlite-campaign.repository.ts',
      'campaign-repository/': 'infrastructure/persistence/sqlite-campaign-repository/',
      'campaign-session-module.ts': 'campaigns-session.module.ts',
      'campaign-studio-module.ts': 'campaign-studio.module.ts',
      'canon-repository.ts': 'infrastructure/persistence/sqlite-canon.repository.ts',
      'checkpoints.ts': 'infrastructure/persistence/sqlite-checkpoint.repository.ts',
      'drafts/studio-service.ts': 'application/studio.service.ts',
      'policy/default-policy.ts': 'domain/policy/default-policy.ts',
      'policy/policy-diff.ts': 'domain/policy/policy-diff.ts',
      'policy/policy-loader.ts': 'infrastructure/campaign-policy.loader.ts',
      'policy/policy-service.ts': 'application/policy.service.ts',
      'policy/policy-summary.ts': 'domain/policy/policy-summary.ts',
      'policy/policy-version-repository.ts':
        'infrastructure/persistence/sqlite-policy-version.repository.ts',
      'policy/policy-version-repository/':
        'infrastructure/persistence/sqlite-policy-version-repository/',
      'policy/types.ts': 'domain/policy/policy.types.ts',
      'sessions/session-repository.ts': 'infrastructure/persistence/sqlite-session.repository.ts',
      'sessions/support.ts': 'application/session-records.ts',
      'sessions/types.ts': 'domain/scene.types.ts',
      'types.ts': 'domain/play-mode.types.ts'
    }
  },
  {
    from: 'src/domains/narrative/',
    to: 'libs/narrative/src/',
    table: {
      'context-service.ts': 'application/narrative-context.service.ts',
      'definition-loader.ts': 'infrastructure/narrative-definitions.loader.ts',
      'narrative-campaign-module.ts': 'narrative-campaign.module.ts',
      'narrative-consequence-repository.ts':
        'infrastructure/persistence/sqlite-narrative-consequence.repository.ts',
      'narrative-influence-service.ts': 'application/narrative-influence.service.ts',
      'narrative-module.ts': 'narrative.module.ts',
      'narrative-ref-repository.ts':
        'infrastructure/persistence/sqlite-narrative-ref.repository.ts',
      'narrative-session-module.ts': 'narrative-session.module.ts',
      'narrative-thread-repository.ts':
        'infrastructure/persistence/sqlite-narrative-thread.repository.ts',
      'pending-narrative-influence-repository.ts':
        'infrastructure/persistence/sqlite-pending-narrative-influence.repository.ts',
      'ports.ts': 'application/ports/narrative-system-source.port.ts',
      'ref-resolver.ts': 'application/narrative-ref-resolver.ts',
      'relationship-state-repository.ts':
        'infrastructure/persistence/sqlite-relationship-state.repository.ts',
      'relationship-state-repository/':
        'infrastructure/persistence/sqlite-relationship-state-repository/',
      'service.ts': 'application/narrative-state.service.ts',
      'service/': 'application/narrative-state-service/',
      'types.ts': 'domain/narrative.types.ts'
    }
  },
  {
    from: 'src/domains/game-system/',
    to: 'libs/game-systems/src/',
    table: {
      'capabilities.ts': 'domain/capability.types.ts',
      'diagnostics.ts': 'domain/module-diagnostics.ts',
      'discovery.ts': 'infrastructure/module-discovery.ts',
      'module-loader.ts': 'infrastructure/system-module.loader.ts',
      'module-root.ts': 'infrastructure/module-root.ts',
      'types.ts': 'application/system-module.types.ts',
      'validation.ts': 'infrastructure/system-module-inspection.ts',
      'validation/': 'infrastructure/system-module-inspection/'
    }
  },
  { from: 'src/plugins/dnd5e-srd-v1/', to: 'libs/plugins/dnd5e-srd-v1/src/', table: {} },

  {
    from: 'src/tools/',
    to: 'libs/',
    table: {
      'cadence.ts': 'combat/src/presenters/mcp/combat.tools.ts',
      'character-projection.ts': 'characters/src/presenters/mcp/character-projection.ts',
      'characters.ts': 'characters/src/presenters/mcp/character.tools.ts',
      'dice.ts': 'checks/src/presenters/mcp/dice.tools.ts',
      'effects.ts': 'characters/src/presenters/mcp/effect.tools.ts',
      'encounter-entities.ts': 'characters/src/presenters/mcp/encounter-entity.tools.ts',
      'index.ts': null,
      'narrative.ts': null,
      'narrative/influence.ts': 'narrative/src/presenters/mcp/narrative-influence.tools.ts',
      'narrative/schemas.ts': 'narrative/src/presenters/mcp/dto/narrative.dto.ts',
      'narrative/state.ts': 'narrative/src/presenters/mcp/narrative-state.tools.ts',
      'owned-items.ts': 'characters/src/presenters/mcp/owned-item.tools.ts',
      'parse-error-message.ts': 'core/src/mcp/parse-error-message.ts',
      'powers.ts': 'characters/src/presenters/mcp/power.tools.ts',
      'recovery.ts': 'characters/src/presenters/mcp/recovery.tools.ts',
      'registry.ts': 'core/src/mcp/tool-registry.ts',
      'resolution.ts': 'checks/src/presenters/mcp/checks.tools.ts',
      'rules.ts': 'rules/src/presenters/mcp/rules.tools.ts',
      'runtime-state-events.ts': 'characters/src/presenters/mcp/runtime-state-events.ts',
      'runtime-state.ts': 'characters/src/presenters/mcp/runtime-state.tools.ts',
      'runtime-subjects.ts': 'characters/src/presenters/mcp/runtime-subjects.ts',
      'scene.ts': 'campaigns/src/presenters/mcp/scene.tools.ts',
      'schemas.ts': 'core/src/mcp/common.dto.ts',
      'tool-contract.ts': 'core/src/mcp/tool-contract.ts',
      'tool-decorator.ts': 'core/src/mcp/tool.decorator.ts',
      'tools-module.ts': 'play/src/application/tool-server/tools.module.ts'
    }
  },

  {
    from: 'src/use-cases/authoring/',
    to: 'libs/',
    table: {
      'checker.ts': 'game-systems/src/application/authoring/module-check.ts',
      'examples.ts': null,
      'module-diagnostics.ts': null,
      'examples/': 'game-systems/src/application/authoring/examples/',
      'examples/cadence-references.ts':
        'game-systems/src/application/authoring/examples/combat-references.ts',
      'examples/run-handlers.ts': 'play/src/application/module-examples/run-handlers.ts',
      'examples/runner.ts': 'play/src/application/module-examples/runner.ts',
      'examples/runtime.ts': 'play/src/application/module-examples/runtime.ts'
    }
  },
  {
    from: 'src/use-cases/scopes/advancement-providers.ts',
    to: 'libs/game-systems/src/infrastructure/built-in-advancement-providers.ts',
    table: {}
  },
  {
    from: 'src/use-cases/',
    to: 'libs/play/src/',
    table: {
      'index.ts': 'index.ts',
      'api/app-paths.ts': 'application/api/app-paths.types.ts',
      'api/domain-types.ts': null,
      'api/handles.ts': 'application/api/handles.types.ts',
      'api/results.ts': 'application/api/results.types.ts',
      'api/views.ts': 'application/api/views.types.ts',
      'api/': 'application/api/',
      'live-session/gm/prompt-resolver.ts': 'infrastructure/prompt-bundle.loader.ts',
      'live-session/gm/types.ts': 'application/live-session/gm/gm.types.ts',
      'live-session/types.ts': 'application/live-session/live-session.types.ts',
      'scopes/app-scope.ts': 'application/scopes/app.scope.ts',
      'scopes/campaign-scope.ts': 'application/scopes/campaign.scope.ts',
      'scopes/session-scope.ts': 'application/scopes/session.scope.ts',
      'storywarden/types.ts': 'application/storywarden/storywarden.types.ts',
      'tool-server/turn-context-file.ts': 'infrastructure/turn-context-file.ts',
      '': 'application/'
    }
  }
];

// ---------------------------------------------------------------------------------------------
// Test rules. A test file `tests/<path>/<name>.test.ts` is colocated with its subject: by
// default the source file `src/<path>/<name>.ts`, or the subject TEST_SUBJECTS names. The spec
// sits next to the subject's new path as `<new name>.spec.ts`. When the test's name extends the
// subject's name (`module-loader-authoring` for `module-loader`), the rest becomes an aspect:
// `system-module.loader.authoring.spec.ts`. TEST_PATHS gives the path of tests that have no
// single subject; TEST_SUPPORT places helpers and fixtures (folder keys end in "/").
// ---------------------------------------------------------------------------------------------

const TEST_SUBJECTS = {
  'tests/apps/tui/extract-selection.test.ts': 'src/apps/tui/mouse/extract-selection.ts',
  'tests/apps/tui/footer.test.tsx': 'src/apps/tui/components/footer.tsx',
  'tests/apps/tui/header.test.tsx': 'src/apps/tui/components/header.tsx',
  'tests/apps/tui/input-box.test.tsx': 'src/apps/tui/components/input-box.tsx',
  'tests/apps/tui/markdown-render.test.ts': 'src/apps/tui/markdown/render.ts',
  'tests/apps/tui/message.test.tsx': 'src/apps/tui/components/message.tsx',
  'tests/apps/tui/osc52.test.ts': 'src/apps/tui/mouse/osc52.ts',
  'tests/apps/tui/parse-mouse.test.ts': 'src/apps/tui/mouse/parse.ts',
  'tests/apps/tui/scrollback.test.tsx': 'src/apps/tui/components/scrollback.tsx',
  'tests/apps/tui/selection-reducer.test.ts': 'src/apps/tui/hooks/use-selection.ts',
  'tests/apps/tui/strip-mouse-fragments.test.ts': 'src/apps/tui/mouse/strip-fragments.ts',
  'tests/apps/tui/suggestion-popup.test.tsx': 'src/apps/tui/components/suggestion-popup.tsx',
  'tests/apps/tui/use-messages.test.ts': 'src/apps/tui/hooks/use-messages.ts',
  'tests/apps/tui/use-mouse.test.tsx': 'src/apps/tui/hooks/use-mouse.ts',
  'tests/apps/tui/use-submit.test.tsx': 'src/apps/tui/hooks/use-submit.ts',
  'tests/apps/mcp-server/server.test.ts': 'src/apps/mcp-server/server.ts',
  'tests/apps/tui/controller/campaign-commands.test.ts':
    'src/apps/tui/controller/create-controller.ts',
  'tests/apps/tui/controller/campaign-onboarding.test.ts':
    'src/apps/tui/controller/create-controller.ts',
  'tests/apps/tui/controller/real-facade.test.ts': 'src/apps/tui/controller/create-controller.ts',
  'tests/apps/tui/controller/session-commands.test.ts':
    'src/apps/tui/controller/create-controller.ts',

  'tests/domains/actors/state/character-state-repositories.test.ts':
    'src/domains/actors/state/runtime-subject-resource-repository.ts',
  'tests/domains/cadence/command-schema.test.ts': 'src/domains/cadence/types.ts',
  'tests/domains/cadence/progression-repositories.test.ts':
    'src/domains/cadence/progression-repository.ts',
  'tests/domains/cadence/service/combat.test.ts':
    'src/domains/cadence/service/command-handlers/combat.ts',
  'tests/domains/cadence/service/encounter-roster.test.ts':
    'src/domains/cadence/service/command-handlers/combat.ts',
  'tests/domains/cadence/service/progression-effects.test.ts':
    'src/domains/cadence/service/side-effects.ts',
  'tests/domains/cadence/service/validation.test.ts': 'src/domains/cadence/service/guards.ts',
  'tests/domains/game-system/module-loader-authoring.test.ts':
    'src/domains/game-system/module-loader.ts',
  'tests/domains/game-system/module-loader-capabilities.test.ts':
    'src/domains/game-system/module-loader.ts',
  'tests/domains/game-system/module-loader-compendium.test.ts':
    'src/domains/game-system/module-loader.ts',
  'tests/domains/game-system/module-loader-manifest.test.ts':
    'src/domains/game-system/module-loader.ts',
  'tests/domains/game-system/module-paths.test.ts':
    'src/domains/game-system/validation/module-paths.ts',
  'tests/domains/narrative/narrative-state-repositories.test.ts':
    'src/domains/narrative/relationship-state-repository.ts',
  'tests/domains/rules/fts-query.test.ts': 'src/domains/rules/rules-service/fts-query.ts',

  'tests/infra/ai/create-agent-runtime.test.ts': 'src/infra/ai/create-agent-runtime.ts',
  'tests/infra/db/row-parsing.test.ts': 'src/domains/campaign/sessions/session-repository.ts',
  'tests/infra/db/transaction.test.ts': 'src/infra/db/database.ts',
  'tests/plugins/dnd5e-srd-v1/provider.test.ts': 'src/plugins/dnd5e-srd-v1/provider.ts',

  'tests/tools/cadence.test.ts': 'src/tools/cadence.ts',
  'tests/tools/narrative.test.ts': 'src/tools/narrative/state.ts',
  'tests/tools/tool-table.test.ts': 'src/tools/tools-module.ts',

  'tests/use-cases/authoring/module-check.test.ts': 'src/use-cases/authoring/checker.ts',
  'tests/use-cases/authoring/module-check-compendium.test.ts': 'src/use-cases/authoring/checker.ts',
  'tests/use-cases/authoring/module-check-examples.test.ts': 'src/use-cases/authoring/checker.ts',
  'tests/use-cases/authoring/module-check-linked-rules.test.ts':
    'src/use-cases/authoring/checker.ts',
  'tests/use-cases/authoring/examples.test.ts': 'src/use-cases/authoring/examples/runner.ts',
  'tests/use-cases/local-studio.test.ts': 'src/use-cases/studio.ts',
  'tests/use-cases/scopes/app-scope.test.ts': 'src/use-cases/scopes/app-scope.ts',
  'tests/use-cases/scopes/campaign-scope.test.ts': 'src/use-cases/scopes/campaign-scope.ts',
  'tests/use-cases/scopes/session-scope.test.ts': 'src/use-cases/scopes/session-scope.ts',
  'tests/use-cases/scopes/advancement-providers.test.ts':
    'src/use-cases/scopes/advancement-providers.ts',
  'tests/use-cases/tool-server/mcp-server-process.test.ts': 'src/use-cases/tool-server/launch.ts',
  'tests/use-cases/tool-server/persistent-tool-registry-paths.test.ts':
    'src/use-cases/tool-server/persistent-tool-registry.ts'
};

// Aspects the default rule cannot derive: the spec is `<subject>.<aspect>.spec.ts`.
const TEST_ASPECTS = {
  'tests/domains/cadence/service/encounter-roster.test.ts': 'encounter-roster',
  'tests/apps/tui/parse-mouse.test.ts': '',
  'tests/apps/tui/controller/campaign-commands.test.ts': 'campaign-commands',
  'tests/apps/tui/controller/campaign-onboarding.test.ts': 'campaign-onboarding',
  'tests/apps/tui/controller/real-facade.test.ts': 'real-facade',
  'tests/apps/tui/controller/session-commands.test.ts': 'session-commands',
  'tests/domains/actors/state/character-state-repositories.test.ts': 'with-effects',
  'tests/domains/narrative/narrative-state-repositories.test.ts': 'all-tables',
  'tests/domains/cadence/command-schema.test.ts': 'command-schema',
  'tests/infra/db/row-parsing.test.ts': 'row-parsing',
  'tests/infra/db/transaction.test.ts': 'transaction',
  'tests/use-cases/authoring/module-check.test.ts': '',
  'tests/use-cases/authoring/module-check-compendium.test.ts': 'compendium',
  'tests/use-cases/authoring/module-check-examples.test.ts': 'examples',
  'tests/use-cases/authoring/module-check-linked-rules.test.ts': 'linked-rules',
  'tests/use-cases/tool-server/persistent-tool-registry-paths.test.ts': 'paths'
};

// Tests without one subject: whole-session integration tests and checks of several classes.
const TEST_PATHS = {
  'tests/architecture/boundaries.test.ts': null,
  'tests/architecture/import-graph.test.ts': null,
  'tests/architecture/import-graph.ts': null,
  'tests/architecture/layout.test.ts': null,
  'tests/architecture/no-type-import-injection.test.ts':
    'tools/architecture/src/no-type-import-injection.spec.ts',

  'tests/e2e/golden-session.test.ts': 'apps/mcp-server-e2e/src/golden-session.spec.ts',
  'tests/apps/mcp-server/server-stdio.test.ts': 'apps/mcp-server-e2e/src/mcp-stdio.spec.ts',

  'tests/infra/db/game-db/campaigns-and-policy.test.ts':
    'libs/campaigns/src/infrastructure/persistence/campaigns-and-policy.spec.ts',
  'tests/infra/db/game-db/characters.test.ts':
    'libs/campaigns/src/infrastructure/persistence/campaign-characters.spec.ts',
  'tests/infra/db/game-db/migrations-and-schema.test.ts':
    'libs/campaigns/src/infrastructure/persistence/migrations-and-schema.spec.ts',
  'tests/infra/db/game-db/turns-and-events.test.ts':
    'libs/narrative/src/infrastructure/persistence/turns-and-events.spec.ts',

  'tests/systems/dnd5e-basic/authoring-examples.test.ts':
    'libs/play/src/application/module-examples/runner.dnd5e-basic.spec.ts',
  'tests/systems/dnd5e-basic/character-sheets.test.ts':
    'libs/game-systems/src/bundled-systems/dnd5e-basic/character-sheets.spec.ts',
  'tests/systems/dnd5e-basic/compendium-records.test.ts':
    'libs/game-systems/src/bundled-systems/dnd5e-basic/compendium-records.spec.ts',
  'tests/systems/dnd5e-basic/module-manifest.test.ts':
    'libs/game-systems/src/bundled-systems/dnd5e-basic/module-manifest.spec.ts',
  'tests/systems/dnd5e-basic/runtime-mechanics.test.ts':
    'libs/game-systems/src/bundled-systems/dnd5e-basic/runtime-mechanics.spec.ts',

  // Specs of characters classes that load a real system module: game-systems is the lowest project
  // that may load one (characters may not import game-systems, which imports characters).
  'tests/domains/actors/actors-campaign-module.test.ts':
    'libs/game-systems/src/bundled-systems/characters/characters-campaign-module.spec.ts',
  'tests/domains/actors/characters/creation-service.test.ts':
    'libs/game-systems/src/bundled-systems/characters/character-creation.spec.ts',
  'tests/domains/actors/characters/schema-validator.test.ts':
    'libs/game-systems/src/bundled-systems/characters/character-schema-validator.spec.ts',
  'tests/domains/actors/characters/service.test.ts':
    'libs/game-systems/src/bundled-systems/characters/character-service.spec.ts',

  'tests/use-cases/live-session/audit-and-explain-turn.test.ts':
    'libs/play/src/application/live-session/audit-and-explain-turn.spec.ts',
  'tests/use-cases/live-session/campaign-and-policy.test.ts':
    'libs/play/src/application/live-session/campaign-and-policy.spec.ts',
  'tests/use-cases/live-session/character-commands.test.ts':
    'libs/play/src/application/live-session/character-commands.spec.ts',
  'tests/use-cases/live-session/lifecycle-and-turns.test.ts':
    'libs/play/src/application/live-session/lifecycle-and-turns.spec.ts',
  'tests/use-cases/live-session/rules-resolution-cadence.test.ts':
    'libs/play/src/application/live-session/rules-checks-combat.spec.ts',
  'tests/use-cases/live-session/runtime-state.test.ts':
    'libs/play/src/application/live-session/runtime-state.spec.ts',
  'tests/use-cases/live-session/standalone-storage.test.ts':
    'libs/play/src/application/live-session/standalone-storage.spec.ts',
  'tests/use-cases/tool-server/persistent-tool-registry/advancement-derived-state.test.ts':
    'libs/play/src/application/tool-server/persistent-tool-registry.advancement-derived-state.spec.ts',
  'tests/use-cases/tool-server/persistent-tool-registry/campaign-pin.test.ts':
    'libs/play/src/application/tool-server/persistent-tool-registry.campaign-pin.spec.ts',
  'tests/use-cases/tool-server/persistent-tool-registry/reconciliation.test.ts':
    'libs/play/src/application/tool-server/persistent-tool-registry.reconciliation.spec.ts',
  'tests/use-cases/tool-server/persistent-tool-registry/turn-context-and-narrative.test.ts':
    'libs/play/src/application/tool-server/persistent-tool-registry.turn-context-and-narrative.spec.ts',
  'tests/use-cases/storywarden.test.ts': 'libs/play/src/application/storywarden.spec.ts',
  'tests/use-cases/api/play-modes.test.ts': 'libs/play/src/application/api/play-modes.spec.ts',

  'tests/support/gm-input.test.ts': 'libs/play/src/testing/gm-input.spec.ts',
  'tests/support/scripted-agent-runtime.test.ts':
    'libs/core/src/testing/scripted-agent-runtime.spec.ts'
};

const TEST_SUPPORT = {
  'tests/apps/mcp-server/__snapshots__/': 'apps/mcp-server-e2e/src/__snapshots__/',
  'tests/apps/tui/controller/fake-storywarden.ts': 'apps/tui/src/testing/fake-storywarden.ts',
  'tests/support/wait-for-frame.ts': 'apps/tui/src/testing/wait-for-frame.ts',

  'tests/domains/cadence/service/support.ts': 'libs/combat/src/testing/combat-service-fixture.ts',
  'tests/domains/game-system/support/module-loader-fixtures.ts':
    'libs/game-systems/src/testing/module-loader-fixtures.ts',
  'tests/use-cases/authoring/support/module-check-fixtures.ts':
    'libs/game-systems/src/testing/module-check-fixtures.ts',

  'tests/fixtures/campaign-alpha/': 'libs/campaigns/src/testing/fixtures/campaign-alpha/',
  'tests/fixtures/campaign-invalid/': 'libs/campaigns/src/testing/fixtures/campaign-invalid/',
  'tests/fixtures/campaign-version-mismatch/':
    'libs/campaigns/src/testing/fixtures/campaign-version-mismatch/',
  'tests/fixtures/escaped-prompts-system/': null,
  'tests/fixtures/escaped-rules-system/': null,
  'tests/fixtures/invalid-plugin-system/': null,

  'tests/support/app-paths.ts': 'libs/play/src/testing/app-paths.ts',
  'tests/support/capability-enabled-system.ts':
    'libs/play/src/testing/capability-enabled-system.ts',
  'tests/support/defined.ts': 'libs/shared/src/testing/defined.ts',
  'tests/support/expect.ts': 'libs/shared/src/testing/expect.ts',
  'tests/support/gm-contexts.ts': 'libs/play/src/testing/gm-contexts.ts',
  'tests/support/gm-input.ts': 'libs/play/src/testing/gm-input.ts',
  'tests/support/mcp-process-registry.ts': 'libs/play/src/testing/mcp-process-registry.ts',
  'tests/support/mcp-stdio.ts': 'apps/mcp-server-e2e/src/support/mcp-stdio.ts',
  'tests/support/scripted-agent-runtime.ts': 'libs/core/src/testing/scripted-agent-runtime.ts',
  'tests/support/scripted-codex.ts': 'apps/mcp-server-e2e/src/support/scripted-codex.ts',
  'tests/support/session-runtime-fixture.ts': 'libs/play/src/testing/session-runtime-fixture.ts',
  'tests/support/systems-root.ts': 'libs/game-systems/src/testing/systems-root.ts',

  'tests/systems/dnd5e-basic/support.ts': 'libs/game-systems/src/testing/dnd5e-basic.ts',

  'tests/tools/fixtures/': 'libs/play/src/testing/tool-fixtures/',
  'tests/tools/fixtures/narrative-tool-outputs.ts':
    'libs/narrative/src/testing/narrative-tool-outputs.ts',
  'tests/tools/tool-fixtures.ts': 'libs/play/src/testing/tool-fixtures.ts',
  'tests/tools/support/fakes.ts': 'libs/shared/src/testing/fakes.ts',
  'tests/tools/support/seed-narrative-state.ts':
    'libs/narrative/src/testing/seed-narrative-state.ts',
  'tests/tools/support/seed-runtime-state.ts': 'libs/characters/src/testing/seed-runtime-state.ts',

  'tests/use-cases/live-session/support.ts': 'libs/play/src/testing/live-session-fixture.ts',
  'tests/use-cases/tool-server/persistent-tool-registry/support.ts':
    'libs/play/src/testing/persistent-tool-registry-fixture.ts'
};

// ---------------------------------------------------------------------------------------------
// Notes. Every source row says what the file is (derived from its new name, or KINDS). The rules
// in noteFor() add the changes later phases make; NOTES adds what no rule derives.
// ---------------------------------------------------------------------------------------------

/** The phase 2 issue that converts each project, where class renames and splits happen. */
const PHASE_2_ISSUE = {
  'apps/tui': 'SW-84',
  'apps/module-check': 'SW-84',
  'apps/mcp-server': 'SW-85',
  'apps/mcp-server-e2e': 'SW-85',
  'libs/audit': 'SW-78',
  'libs/rules': 'SW-78',
  'libs/game-systems': 'SW-79',
  'libs/plugins/dnd5e-srd-v1': 'SW-79',
  'libs/characters': 'SW-80',
  'libs/combat': 'SW-81',
  'libs/checks': 'SW-81',
  'libs/campaigns': 'SW-82',
  'libs/narrative': 'SW-82',
  'libs/play': 'SW-83',
  'libs/core': 'SW-77',
  'libs/shared': 'SW-77'
};

/** What a file is, where the new name does not say it. */
const KINDS = {
  'src/domains/actors/advancement/provider-registry.ts': 'functions: provider registry mechanics',
  'src/domains/actors/characters/character-scope.ts': 'rule class',
  'src/domains/actors/encounter-entities/compendium-blueprints.ts': 'rule class',
  'src/domains/actors/owned-collections/collection-legality.ts': 'rule class',
  'src/domains/actors/owned-collections/granted-powers.ts': 'rule class',
  'src/domains/actors/runtime-subject-sheets.ts': 'rule class',
  'src/domains/actors/state/character-effect-expiry.ts': 'rule class',
  'src/domains/actors/state/character-reconciliation-recorder.ts': 'rule class',
  'src/domains/actors/characters/schema-validator.ts': 'class built from a schema file',
  'src/domains/cadence/combatant-remover.ts':
    'rule class: implements the CombatantRemoval port of characters',
  'src/domains/cadence/projector.ts': 'class: rebuilds combat state from progression records',
  'src/domains/narrative/ref-resolver.ts': 'rule class',
  'src/domains/game-system/diagnostics.ts': 'types, functions and the ModuleDiagnosticsSink class',
  'src/domains/game-system/validation.ts': 'functions: reads and validates a module directory',
  'src/infra/ai/runtime.ts': 'port: AgentRuntime and its types',
  'src/domains/campaign/sessions/support.ts':
    'functions: scene state, recap and checkpoint snapshots',
  'src/tools/schemas.ts': 'tool DTO schemas shared by every presenters/mcp folder'
};

const NOTES = {
  'tests/use-cases/tool-server/persistent-tool-registry/support.ts':
    'fixture of the persistent registry specs; SW-85 moves it with them to apps/mcp-server/src/testing/ (6.3)',
  'tests/use-cases/tool-server/persistent-tool-registry-paths.test.ts':
    "SW-85 moves it next to the MCP server's session provider in apps/mcp-server/src/ (6.3)",
  'tests/use-cases/tool-server/mcp-server-process.test.ts':
    "keeps its check that the launch entry exists, against the built bundle, so play's test target depends on @storywarden/mcp-server:build (9.3)",
  'tests/support/mcp-process-registry.ts': 'SW-85 moves it to apps/mcp-server/src/testing/ (6.3)',
  'tests/use-cases/tool-server/persistent-tool-registry/':
    "SW-85 moves these specs next to the MCP server's session provider in apps/mcp-server/src/ (6.3)",
  'src/apps/module-check/main.ts':
    'SW-84 runs it on a Nest application context and parses its arguments with parseArgs (section 14)',
  'src/use-cases/tool-server/session-tool-registry.ts':
    'SW-85 replaces it with McpServerModule.forSession and the MCP server wrapper (6.3)',
  'src/use-cases/tool-server/persistent-tool-registry.ts':
    'SW-85 replaces it with McpServerModule.forSession and the MCP server wrapper (6.3)',
  'src/apps/mcp-server/server.ts': 'SW-85 replaces it with the thin wrapper over the MCP SDK (6.3)',
  'src/domains/game-system/module-root.ts':
    'path containment only: each app passes the systems root in (section 14)',
  'src/domains/actors/runtime-subject.ts':
    'moves to the shared kernel: RuntimeSubjectRef is the reference combat, checks and characters share',
  'src/domains/actors/actors-campaign-module.ts':
    'merged into characters.module.ts and deleted in SW-80',
  'src/domains/actors/actors-session-module.ts':
    'merged into characters.module.ts and deleted in SW-80',
  'src/domains/cadence/cadence-session-module.ts':
    'merged into combat.module.ts and deleted in SW-81',
  'src/domains/campaign/campaign-session-module.ts':
    'merged into campaigns.module.ts and deleted in SW-82',
  'src/domains/campaign/campaign-studio-module.ts':
    'merged into campaigns.module.ts and deleted in SW-82',
  'src/domains/narrative/narrative-campaign-module.ts':
    'merged into narrative.module.ts and deleted in SW-82',
  'src/domains/narrative/narrative-session-module.ts':
    'merged into narrative.module.ts and deleted in SW-82',
  'src/domains/resolution/resolution-campaign-module.ts': 'becomes the Nest ChecksModule in SW-81',
  'src/domains/rules/ports.ts':
    'RulesPackSource → RulesSystem in SW-78, like the other system ports (5.3)',
  'src/domains/rules/types.ts':
    'SW-76 moves packScopedRefSchema and PackScopedRef to libs/shared/src/domain/pack-scoped-ref.ts (shared kernel)',
  'src/domains/game-system/types.ts':
    'application, not domain: it value-imports the definition schemas of other contexts',
  'src/infra/db/database.ts':
    'each app build copies the migrations next to its bundle; SW-77 turns TransactionRunner into an abstract class (section 8)',
  'src/tools/index.ts': 'only re-exports, and nothing imports it',
  'src/tools/narrative.ts':
    'only re-exports the two narrative tool classes; importers import their files',
  'src/tools/registry.ts':
    'stays: the one tool registry of the MCP and in-process paths (section 6)',
  'src/tools/tool-contract.ts':
    'stays: input parsing, output validation and error texts of every tool (section 6)',
  'src/tools/tool-decorator.ts':
    'a legacy decorator with the same API (spike, section 6); it stays',
  'src/tools/parse-error-message.ts': 'stays with the tool contract',
  'src/tools/tools-module.ts': 'SW-83 replaces it with TOOL_PROVIDERS (section 6.2)',
  'src/use-cases/api/domain-types.ts': 'only re-exports; its lines move to libs/play/src/index.ts',
  'src/use-cases/authoring/examples.ts':
    'only re-exports; its lines move to libs/game-systems/src/index.ts',
  'src/use-cases/authoring/module-diagnostics.ts':
    'only re-exports game-system diagnostics; module-check imports @storywarden/game-systems',
  'src/use-cases/authoring/examples/run-handlers.ts':
    'example harness: runs module examples through the runtime, which play composes; only specs import it',
  'src/use-cases/authoring/examples/runner.ts':
    'example harness: runs module examples through the runtime, which play composes; only specs import it',
  'src/use-cases/authoring/examples/runtime.ts':
    'example harness: builds the runtime an example runs on; SW-83 builds it from the Nest modules',
  'src/use-cases/live-session/checkpoint-saving.ts':
    'moves to libs/campaigns/src/application/ in SW-82: it needs no live-session state',
  'src/use-cases/scopes/advancement-providers.ts':
    'the one place that registers built-in plugins; becomes BuiltInAdvancementProviders, a GameSystemsModule provider, in SW-79 (2.4)',
  'src/use-cases/scopes/index.ts': 'deleted with the scope classes in SW-83',
  'src/use-cases/tool-server/launch.ts':
    'launches the built MCP server, with the entry path from the app; an injection token from SW-83 (section 14)',

  'tests/architecture/boundaries.test.ts':
    'pins eslint/boundaries.mjs, which the move retires; SW-76 adds tools/architecture specs',
  'tests/architecture/import-graph.test.ts':
    'the Nx project graph and the layer rule replace it (SW-76)',
  'tests/architecture/import-graph.ts': 'helper of import-graph.test.ts',
  'tests/architecture/layout.test.ts':
    'checks the src/ layout, which the move retires; SW-76 adds tools/architecture specs',
  'tests/architecture/no-type-import-injection.test.ts':
    'pins eslint/no-type-import-injection.mjs, which stays; runs in the tools/architecture project that SW-76 adds',
  'tests/fixtures/escaped-prompts-system/': 'unused: no test reads it',
  'tests/fixtures/escaped-rules-system/': 'unused: no test reads it',
  'tests/fixtures/invalid-plugin-system/': 'unused: no test reads it',
  'tests/e2e/golden-session.test.ts': 'regression guard: the golden session',
  'tests/apps/mcp-server/server-stdio.test.ts':
    'regression guard: MCP stdio and the tools/list snapshot',
  'tests/apps/mcp-server/__snapshots__/':
    'regression guard: the tools/list snapshot; .prettierignore follows it',
  'tests/tools/tool-table.test.ts':
    'regression guard: the tool order, 57 tools with a turn context and 56 without',
  'tests/tools/support/fakes.ts':
    'SW-76 splits it: createFakeEventLog → libs/audit/src/testing/, fakeStoredCharacter → libs/characters/src/testing/, notStubbed stays',
  'tests/infra/db/game-db/migrations-and-schema.test.ts':
    'tests the core migrations through the campaigns repository; SW-86 moves the schema checks to libs/core/src/database/',
  'tests/infra/db/game-db/turns-and-events.test.ts':
    'uses campaigns, audit and narrative tables, so it lives in narrative',
  'tests/tools/narrative.test.ts':
    "imports narrativeToolOutputs from ../../testing/narrative-tool-outputs, not through play's tool-fixtures",
  'tests/tools/fixtures/narrative-tool-outputs.ts':
    "narrative owns its tool outputs; play's tool fixture table imports them from @storywarden/narrative/testing",
  'tests/apps/tui/controller/real-facade.test.ts':
    'imports createScriptedAgentRuntime from @storywarden/play/testing, which re-exports it from core',
  'tests/plugins/dnd5e-srd-v1/provider.test.ts':
    'SW-76 builds its registry with withLookupCheck(dnd5eSrdV1Provider) instead of importing game-systems',
  'tests/domains/actors/actors-campaign-module.test.ts':
    'loads real system modules, so it lives in game-systems; SW-80 rewrites it as characters.module.spec.ts',
  'tests/domains/actors/characters/creation-service.test.ts':
    'loads real system modules, so it lives in game-systems',
  'tests/domains/actors/characters/schema-validator.test.ts':
    'loads real system modules, so it lives in game-systems',
  'tests/domains/actors/characters/service.test.ts':
    'loads real system modules, so it lives in game-systems'
};

// ---------------------------------------------------------------------------------------------
// Mapping.
// ---------------------------------------------------------------------------------------------

function listFiles() {
  return execFileSync('git', ['ls-files', 'src', 'tests'], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)
    .sort();
}

/** Looks a relative path up in a table: the exact key, else the longest folder key. */
function lookUp(table, rel) {
  if (Object.hasOwn(table, rel)) return { key: rel, value: table[rel], rest: '' };

  let best;
  for (const key of Object.keys(table)) {
    if (key.endsWith('/') || key === '') {
      if (rel.startsWith(key) && (!best || key.length > best.length)) best = key;
    }
  }

  return best === undefined
    ? undefined
    : { key: best, value: table[best], rest: rel.slice(best.length) };
}

function mapSource(file) {
  const rule = SOURCE_RULES.filter(
    (r) => file === r.from || (r.from.endsWith('/') && file.startsWith(r.from))
  ).sort((a, b) => b.from.length - a.from.length)[0];

  if (!rule) throw new Error(`No source rule for ${file}`);
  if (file === rule.from) return rule.to;

  const rel = file.slice(rule.from.length);
  const hit = lookUp(rule.table, rel);

  if (!hit) return path.posix.normalize(rule.to + rel);
  if (hit.value === null) return null;

  return path.posix.normalize(rule.to + hit.value + hit.rest);
}

function testExtension(file) {
  return file.endsWith('.tsx') ? '.tsx' : '.ts';
}

function mirrorSubject(file) {
  const candidate = file.replace(/^tests\//, 'src/').replace(/\.test\.tsx?$/, '');
  return ['.ts', '.tsx'].map((ext) => candidate + ext).find((c) => fs.existsSync(c));
}

function mapTest(file, sources) {
  if (Object.hasOwn(TEST_PATHS, file)) return TEST_PATHS[file];

  const subject = TEST_SUBJECTS[file] ?? mirrorSubject(file);
  if (!subject) throw new Error(`No subject for ${file}; add it to TEST_SUBJECTS or TEST_PATHS`);

  const target = sources.get(subject);
  if (!target) throw new Error(`Subject ${subject} of ${file} has no new path`);

  const oldBase = path.posix.basename(subject).replace(/\.tsx?$/, '');
  const testBase = path.posix.basename(file).replace(/\.test\.tsx?$/, '');
  const aspect = Object.hasOwn(TEST_ASPECTS, file)
    ? TEST_ASPECTS[file]
    : testBase.startsWith(`${oldBase}-`)
      ? testBase.slice(oldBase.length + 1)
      : '';
  const newBase = path.posix.basename(target).replace(/\.tsx?$/, '');

  return path.posix.join(
    path.posix.dirname(target),
    `${newBase}${aspect ? `.${aspect}` : ''}.spec${testExtension(file)}`
  );
}

function mapSupport(file) {
  const hit = lookUp(TEST_SUPPORT, file);
  if (!hit || hit.key === '') throw new Error(`No test support rule for ${file}`);
  return hit.value === null ? null : hit.value + hit.rest;
}

function buildMap() {
  const files = listFiles();
  const map = new Map();

  for (const file of files.filter((f) => f.startsWith('src/'))) map.set(file, mapSource(file));

  for (const file of files.filter((f) => f.startsWith('tests/'))) {
    const isTest = /\.test\.tsx?$/.test(file) || Object.hasOwn(TEST_PATHS, file);
    map.set(file, isTest ? mapTest(file, map) : mapSupport(file));
  }

  return map;
}

// ---------------------------------------------------------------------------------------------
// Notes.
// ---------------------------------------------------------------------------------------------

function projectOf(newPath) {
  const parts = newPath.split('/');
  if (parts[0] === 'libs' && parts[1] === 'plugins') return parts.slice(0, 3).join('/');
  return parts.slice(0, 2).join('/');
}

function pascal(kebab) {
  return kebab
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

const SUFFIX_KINDS = {
  module: 'module',
  service: 'service',
  repository: 'repository',
  tools: 'MCP tools',
  loader: 'loader',
  types: 'types and schemas',
  port: 'port',
  ports: 'ports',
  scope: 'scope class, removed in SW-83',
  decorator: 'decorator',
  error: 'domain error',
  dto: 'tool DTO schemas',
  spec: 'spec'
};

/** The role suffix of a file name (`x.repository.ts` → `repository`), if it has one. */
function suffixOf(newPath) {
  const match = /\.([a-z-]+)\.tsx?$/.exec(path.posix.basename(newPath));
  return match && Object.hasOwn(SUFFIX_KINDS, match[1]) ? match[1] : undefined;
}

/** The class name a file name implies: `sqlite-turn.repository.ts` → `SqliteTurnRepository`. */
function impliedClassName(newPath) {
  const base = path.posix.basename(newPath).replace(/\.tsx?$/, '');
  const [name, suffix] = base.split('.');
  if (suffix === undefined) return pascal(name);
  if (['types', 'ports', 'dto', 'spec', 'decorator'].includes(suffix)) return undefined;
  if (suffix === 'port') return pascal(name);
  return pascal(name) + pascal(suffix);
}

/** Replaces an old context name in an identifier: `CadenceProjector` → `CombatProjector`. */
function renameContext(identifier) {
  return identifier
    .replace('Cadence', 'Combat')
    .replace('Actors', 'Characters')
    .replace('Resolution', 'Check');
}

function mainClass(content) {
  return /^export (?:abstract )?class (\w+)/m.exec(content)?.[1];
}

function sourceNote(file, newPath) {
  const notes = [];
  const content = fs.readFileSync(file, 'utf8');
  const project = projectOf(newPath);
  const issue = PHASE_2_ISSUE[project];
  const suffix = suffixOf(newPath);
  const base = path.posix.basename(newPath);

  if (Object.hasOwn(KINDS, file)) notes.push(KINDS[file]);
  else if (base === 'index.ts') notes.push('public API (re-exports)');
  else if (suffix) notes.push(SUFFIX_KINDS[suffix]);
  else if (file.endsWith('.sql')) notes.push('SQL migration');
  else if (file.endsWith('.d.ts')) notes.push('type declarations');
  else if (project.startsWith('apps/'))
    notes.push(file.endsWith('.tsx') ? 'ink component' : 'app code');
  else if (mainClass(content)) notes.push('class');
  else
    notes.push(/^export (?:async )?function/m.test(content) ? 'functions' : 'types and constants');

  if (
    suffix === 'repository' &&
    /^export interface (\w+)/m.test(content) &&
    newPath.includes('/infrastructure/')
  ) {
    const portName = base.replace(/^sqlite-/, '').replace(/\.ts$/, '');
    notes.push(
      `${issue} moves its interface to application/ports/${portName}.ts as the abstract class ${impliedClassName(portName + '.ts')}`
    );
  }

  if (suffix === 'ports')
    notes.push(
      `${issue} splits it: one abstract class per port, each in application/ports/<name>.port.ts`
    );

  if (
    /(?:class|interface) \w+(?:Module|Scope) \{/.test(content) &&
    suffix === 'module' &&
    !NOTES[file]
  ) {
    notes.push(`hand-written module class; the Nest module replaces it in ${issue}`);
  }

  const found = mainClass(content);
  const implied = impliedClassName(newPath);
  const renamedRole = ['service', 'repository', 'tools', 'scope', 'error', 'loader'].includes(
    suffix
  );
  const oldContextName = !suffix && /Cadence|Actors|Resolution/.test(found ?? '');
  if (found && implied && found !== implied && !project.startsWith('apps/') && renamedRole) {
    notes.push(`class ${found} → ${implied} in ${issue}`);
  } else if (found && oldContextName) {
    notes.push(`class ${found} → ${renameContext(found)} in ${issue}`);
  }

  if (/new URL\('\.\.\//.test(content))
    notes.push('phase 1 rewrites its relative import.meta.url path');
  if (NOTES[file]) notes.push(NOTES[file]);

  return notes.join('; ');
}

/** Whether a test file reaches the campaigns repositories from a project that may not import campaigns. */
function needsGameDbSeeds(file, newPath, map) {
  if (!newPath || !/\.tsx?$/.test(file)) return false;
  const from = TAGS[projectOf(newPath)];
  if (ALLOWED[from]?.includes('campaigns') || from === 'campaigns') return false;
  return importsOf(file).some(({ specifier, names }) =>
    reachedFiles(file, specifier, names).some(
      (target) => projectOf(map.get(target) ?? '') === 'libs/campaigns'
    )
  );
}

function testNote(file, newPath, map) {
  const notes = [];
  const folderNote = Object.entries(NOTES).find(
    ([key]) => key.endsWith('/') && file.startsWith(key)
  );

  if (newPath === null) notes.push('deleted in phase 1');
  else if (/\.spec\.tsx?$/.test(newPath)) notes.push('spec');
  else if (/\.(ya?ml|md|json)$/.test(file)) notes.push('fixture');
  else notes.push('test support');

  const content = fs.readFileSync(file, 'utf8');
  if (newPath !== null && /new URL\('\.\.\//.test(content)) {
    notes.push('phase 1 rewrites its relative import.meta.url paths');
  }
  if (
    newPath !== null &&
    /process\.cwd\(\)[^\n]*systems|path\.join\(process\.cwd\(\), 'systems'/.test(content)
  ) {
    notes.push(
      "phase 1 takes the systems root from @storywarden/game-systems/testing instead of process.cwd(), because Nx runs each project's tests in its own folder"
    );
  }
  if (needsGameDbSeeds(file, newPath, map)) {
    notes.push(
      'SW-76 seeds its campaign and session rows with @storywarden/core/testing instead of the campaigns repository'
    );
  }
  if (NOTES[file]) notes.push(NOTES[file]);
  else if (folderNote) notes.push(folderNote[1]);

  return notes.join('; ');
}

function noteFor(file, newPath, map) {
  if (file.startsWith('tests/')) return testNote(file, newPath, map);
  if (newPath === null) return `deleted in phase 1: ${NOTES[file]}`;
  return sourceNote(file, newPath);
}

// ---------------------------------------------------------------------------------------------
// CSV.
// ---------------------------------------------------------------------------------------------

function csvField(value) {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function renderCsv(map) {
  const lines = ['old_path,new_path,notes'];
  for (const [file, newPath] of map) {
    lines.push([file, newPath ?? '', noteFor(file, newPath, map)].map(csvField).join(','));
  }
  return `${lines.join('\n')}\n`;
}

function parseCsv(text) {
  const rows = [];
  for (const line of text.trimEnd().split('\n').slice(1)) {
    const fields = [];
    let field = '';
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const char = line[i];
      if (quoted && char === '"' && line[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') quoted = !quoted;
      else if (char === ',' && !quoted) {
        fields.push(field);
        field = '';
      } else field += char;
    }
    fields.push(field);
    rows.push(fields);
  }
  return rows;
}

// ---------------------------------------------------------------------------------------------
// Check.
// ---------------------------------------------------------------------------------------------

function check(map) {
  const problems = [];
  const csv = fs.existsSync(CSV_PATH) ? fs.readFileSync(CSV_PATH, 'utf8') : '';
  const rows = parseCsv(csv);
  const files = listFiles();
  const seen = new Map();

  if (csv !== renderCsv(map))
    problems.push(`${CSV_PATH} is stale: run node tools/nest-nx-file-map.mjs`);

  for (const [oldPath, newPath] of rows) {
    if (seen.has(oldPath)) problems.push(`duplicate row: ${oldPath}`);
    seen.set(oldPath, newPath);
  }
  for (const file of files) if (!seen.has(file)) problems.push(`missing row: ${file}`);
  for (const oldPath of seen.keys())
    if (!files.includes(oldPath)) problems.push(`row for a missing file: ${oldPath}`);

  const targets = new Map();
  for (const [oldPath, newPath] of seen) {
    if (newPath === '') continue;
    if (!/^(apps|libs|tools\/architecture)\//.test(newPath))
      problems.push(`target outside apps/, libs/ and tools/architecture/: ${oldPath} → ${newPath}`);
    if (/\.test\.tsx?$/.test(newPath)) problems.push(`test not renamed to .spec: ${newPath}`);
    if (/\.spec\.tsx?$/.test(newPath) && !oldPath.startsWith('tests/'))
      problems.push(`spec name for a source file: ${oldPath}`);
    if (targets.has(newPath))
      problems.push(`two files move to ${newPath}: ${targets.get(newPath)} and ${oldPath}`);
    targets.set(newPath, oldPath);
  }

  return problems;
}

// ---------------------------------------------------------------------------------------------
// Report: the project edges and layer imports the map implies, against the target rules.
// ---------------------------------------------------------------------------------------------

const TAGS = {
  'apps/tui': 'tui',
  'apps/mcp-server': 'mcp-server',
  'apps/mcp-server-e2e': 'mcp-server-e2e',
  'apps/module-check': 'module-check',
  'libs/audit': 'audit',
  'libs/rules': 'rules',
  'libs/characters': 'characters',
  'libs/combat': 'combat',
  'libs/checks': 'checks',
  'libs/campaigns': 'campaigns',
  'libs/narrative': 'narrative',
  'libs/game-systems': 'game-systems',
  'libs/play': 'play',
  'libs/core': 'core',
  'libs/shared': 'shared',
  'libs/plugins/dnd5e-srd-v1': 'plugins',
  'tools/architecture': 'tooling'
};

/** The target dependency rules (scope tags), as in docs/architecture/nest-nx-target.md. */
const ALLOWED = {
  shared: [],
  core: ['shared'],
  audit: ['core', 'shared'],
  rules: ['audit', 'core', 'shared'],
  characters: ['audit', 'rules', 'core', 'shared'],
  combat: ['characters', 'audit', 'core', 'shared'],
  checks: ['characters', 'audit', 'core', 'shared'],
  campaigns: ['characters', 'audit', 'core', 'shared'],
  narrative: ['characters', 'audit', 'campaigns', 'core', 'shared'],
  plugins: ['characters', 'rules', 'shared'],
  'game-systems': [
    'characters',
    'combat',
    'narrative',
    'checks',
    'rules',
    'plugins',
    'core',
    'shared'
  ],
  play: [
    'audit',
    'rules',
    'characters',
    'combat',
    'checks',
    'campaigns',
    'narrative',
    'game-systems',
    'core',
    'shared'
  ],
  tui: ['play', 'shared'],
  'mcp-server': [
    'play',
    'audit',
    'rules',
    'characters',
    'combat',
    'checks',
    'campaigns',
    'narrative',
    'game-systems',
    'core',
    'shared'
  ],
  'module-check': ['game-systems', 'core', 'shared'],
  'mcp-server-e2e': [
    'play',
    'audit',
    'rules',
    'characters',
    'combat',
    'checks',
    'campaigns',
    'narrative',
    'game-systems',
    'core',
    'shared'
  ],
  tooling: []
};

const ALIASES = JSON.parse(fs.readFileSync('package.json', 'utf8')).imports;

function resolveImport(file, specifier) {
  let target;
  if (specifier.startsWith('#')) {
    const key = Object.keys(ALIASES).find((k) => specifier.startsWith(k.replace('*', '')));
    if (!key) return undefined;
    target = path.posix.normalize(
      ALIASES[key].replace('./', '').replace('*', specifier.slice(key.length - 1))
    );
  } else if (specifier.startsWith('.')) {
    target = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
  } else return undefined;

  const stem = target.replace(/\.js$/, '');
  return ['.ts', '.tsx', '/index.ts'].map((ext) => stem + ext).find((c) => fs.existsSync(c));
}

function importsOf(file) {
  const content = fs.readFileSync(file, 'utf8');
  const found = [];
  const pattern = /^(import|export)(\s+type)?([\s\S]*?)from\s+'([^']+)';/gm;
  for (const match of content.matchAll(pattern)) {
    const names = [
      ...(match[3].match(/\{([\s\S]*)\}/)?.[1] ?? '').matchAll(/(?:type\s+)?(\w+)(?:\s+as\s+\w+)?/g)
    ]
      .map((m) => m[1])
      .filter((name) => name !== 'type');
    found.push({ specifier: match[4], typeOnly: Boolean(match[2]), names });
  }
  return found;
}

/** The files an index.ts re-exports each name from, so imports through an index count as imports of the file. */
function reExportSources(indexFile) {
  const sources = new Map();
  for (const { specifier, names } of importsOf(indexFile)) {
    const resolved = resolveImport(indexFile, specifier);
    if (!resolved) continue;
    for (const name of names) sources.set(name, resolved);
    if (names.length === 0) sources.set(`*${resolved}`, resolved);
  }
  return sources;
}

/** Whether a file declares an export of this name itself. */
function declaresExport(file, name) {
  const content = fs.readFileSync(file, 'utf8');
  const declaration = new RegExp(
    `^export (?:declare )?(?:abstract )?(?:async )?(?:const|let|function|class|type|interface|enum) ${name}\\b`,
    'm'
  );
  return declaration.test(content);
}

/**
 * Resolves an import to the files that define the imported names, looking through barrels: an
 * index file's named re-exports and its `export *` lines. The move rewrites each import the same
 * way, to the entry point of the project that defines the name.
 */
function reachedFiles(file, specifier, names) {
  const resolved = resolveImport(file, specifier);
  if (!resolved) return [];
  if (!resolved.endsWith('/index.ts')) return [resolved];
  const sources = reExportSources(resolved);
  const wildcards = [...sources].filter(([key]) => key.startsWith('*')).map(([, value]) => value);
  const reached = new Set();
  for (const name of names) {
    const source =
      sources.get(name) ?? wildcards.find((candidate) => declaresExport(candidate, name));
    if (source) reached.add(source);
  }
  return reached.size > 0 ? [...reached] : [resolved];
}

function layerOf(newPath) {
  const match = /^libs\/(?:plugins\/)?[^/]+\/src\/([^/]+)\//.exec(newPath);
  if (!match) return 'root';
  return ['domain', 'application', 'infrastructure', 'presenters', 'testing'].includes(match[1])
    ? match[1]
    : 'root';
}

const LAYER_ALLOWED = {
  domain: ['domain'],
  application: ['application', 'domain'],
  infrastructure: ['infrastructure', 'application', 'domain'],
  presenters: ['presenters', 'application', 'domain'],
  testing: ['domain', 'application', 'infrastructure', 'presenters', 'root', 'testing'],
  root: ['domain', 'application', 'infrastructure', 'presenters', 'root']
};

function report(map) {
  const edges = new Map();
  const forbidden = [];
  const layerHits = [];
  const crossDomain = [];

  for (const [file, newPath] of map) {
    if (!newPath || !/\.tsx?$/.test(file)) continue;
    const from = projectOf(newPath);
    const isSpec =
      /\.spec\.tsx?$/.test(newPath) || newPath.includes('/testing/') || newPath.includes('-e2e/');

    for (const { specifier, typeOnly, names } of importsOf(file)) {
      for (const resolved of reachedFiles(file, specifier, names)) {
        const targetPath = map.get(resolved);
        if (!targetPath) continue;
        const to = projectOf(targetPath);

        if (from !== to) {
          const key = `${from} → ${to}`;
          edges.set(key, (edges.get(key) ?? 0) + 1);
          if (!ALLOWED[TAGS[from]]?.includes(TAGS[to])) {
            forbidden.push(`${key}${isSpec ? ' (test)' : ''}: ${file} imports ${resolved}`);
          }
          const sharedKernel = /^libs\/shared\/src\/(?:domain|util)\//.test(targetPath);
          if (layerOf(newPath) === 'domain' && !isSpec && !sharedKernel && !typeOnly) {
            crossDomain.push(`${newPath} value-imports ${targetPath}`);
          }
        } else if (from.startsWith('libs/') && !isSpec) {
          const fromLayer = layerOf(newPath);
          const toLayer = layerOf(targetPath);
          if (!LAYER_ALLOWED[fromLayer].includes(toLayer)) {
            layerHits.push(
              `${fromLayer} → ${toLayer}${typeOnly ? ' (type)' : ''}: ${newPath} imports ${targetPath}`
            );
          }
        }
      }
    }
  }

  print('# Project edges');
  for (const [key, count] of [...edges].sort()) print(`${key} (${count})`);
  print(`\n# Edges the target rules forbid (${forbidden.length})`);
  for (const line of forbidden.sort()) print(line);
  print(`\n# Domain files that value-import another project (${crossDomain.length})`);
  for (const line of crossDomain.sort()) print(line);
  print(`\n# Imports across layers the layer rule forbids (${layerHits.length})`);
  for (const line of layerHits.sort()) print(line);
}

// ---------------------------------------------------------------------------------------------

const map = buildMap();
const mode = process.argv[2];

if (mode === '--check') {
  const problems = check(map);
  for (const problem of problems) printError(problem);
  if (problems.length > 0) process.exit(1);
  print(`${CSV_PATH}: ${map.size} rows, one per file under src/ and tests/`);
} else if (mode === '--report') {
  report(map);
} else {
  fs.writeFileSync(CSV_PATH, renderCsv(map));
  print(`wrote ${CSV_PATH} (${map.size} rows)`);
}
