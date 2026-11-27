import type { CadenceDefinitionsDocument } from '#domains/cadence/types.js';
import type { loadCharacterStateDefinitions } from '#domains/actors/state/definition-loader.js';
import type { createCharacterSchemaValidator } from '#domains/actors/characters/schema-validator.js';
import type { ResolutionProfile } from '#domains/resolution/types.js';
import type { ModuleDiagnosticsSink } from '../diagnostics.js';
import { validateModuleExamples } from '../examples.js';
import { resolveOptionalReadableModulePath } from './module-paths.js';
import type { LoadedRuleDocument } from './types.js';

type ExamplesSectionInput = {
  rules: LoadedRuleDocument[];
  stateDefinitions: ReturnType<typeof loadCharacterStateDefinitions> | null;
  resolution: { profiles: ResolutionProfile[] } | null | undefined;
  cadence: { definitions: CadenceDefinitionsDocument } | null | undefined;
  characterSchemaValidator: ReturnType<typeof createCharacterSchemaValidator> | undefined;
};

function collectKnownIds(input: ExamplesSectionInput) {
  const { rules, stateDefinitions, resolution, cadence } = input;

  return {
    ruleIds: new Set(rules.map((rule) => rule.rule.id)),
    ...(stateDefinitions
      ? {
          resourceIds: new Set(stateDefinitions.resources.resources.map((resource) => resource.id)),
          effectIds: new Set(stateDefinitions.effects.effects.map((effect) => effect.id)),
          recoveryIds: new Set(stateDefinitions.resources.recoveries.map((recovery) => recovery.id))
        }
      : {}),
    ...(resolution
      ? {
          profileIds: new Set(resolution.profiles.map((profile) => profile.id))
        }
      : {}),
    ...(cadence
      ? {
          counterIds: new Set(cadence.definitions.counters.map((counter) => counter.id)),
          travelPaceIds: new Set(cadence.definitions.travelPaces.map((pace) => pace.id)),
          restKindIds: new Set(cadence.definitions.restKinds.map((restKind) => restKind.id)),
          actionSlotIds: new Set(cadence.definitions.actionSlots.map((slot) => slot.id))
        }
      : {})
  };
}

/** Validates the optional authoring-only `examples/` directory against the loaded sections. */
export function validateExamplesSection(sink: ModuleDiagnosticsSink, input: ExamplesSectionInput) {
  const examplesDir = resolveOptionalReadableModulePath(sink, 'examples', 'directory', 'examples');

  if (!examplesDir) {
    return;
  }

  const { identity } = sink;

  sink.diagnostics.push(
    ...validateModuleExamples({
      identity: {
        rootDir: identity.rootDir,
        moduleId: identity.moduleId,
        moduleVersion: identity.moduleVersion
      },
      knownIds: collectKnownIds(input),
      examplesDir,
      characterSchemaValidator: input.characterSchemaValidator
    })
  );
}
