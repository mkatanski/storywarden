import { createCharacterSchemaValidator } from '@storywarden/characters';
import { ModuleDiagnosticsSink, type ModuleDiagnostic } from '../../../domain/module-diagnostics';
import type { LoadedSystemModule } from '../../system-module.types';
import { resolveOptionalReadableModulePath } from '../../../infrastructure/system-module-inspection/module-paths';
import type { ExampleKnownIds } from './types';
import { validateModuleExamples } from './validation';

/** The ids an example may reference, read from the module that loaded. Absent sections add no set. */
function collectKnownIds(module: LoadedSystemModule): ExampleKnownIds {
  const { rules, resources, effects, resolution, cadence } = module;

  return {
    ruleIds: new Set(rules.map((rule) => rule.id)),
    resourceIds: new Set(resources.resources.map((resource) => resource.id)),
    effectIds: new Set(effects.effects.map((effect) => effect.id)),
    recoveryIds: new Set(resources.recoveries.map((recovery) => recovery.id)),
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

/**
 * Validates the optional authoring-only `examples/` directory of a module that loaded: each
 * document's shape, its character sheets against the module's character schema, and every id it
 * references against the module's rules, state definitions, resolution profiles and cadence.
 */
export function validateLoadedModuleExamples(module: LoadedSystemModule): ModuleDiagnostic[] {
  const sink = new ModuleDiagnosticsSink({
    rootDir: module.rootDir,
    moduleId: module.id,
    moduleVersion: module.version
  });
  const examplesDir = resolveOptionalReadableModulePath(sink, 'examples', 'directory', 'examples');

  if (!examplesDir) {
    return sink.diagnostics;
  }

  sink.diagnostics.push(
    ...validateModuleExamples({
      identity: sink.identity,
      knownIds: collectKnownIds(module),
      examplesDir,
      characterSchemaValidator: createCharacterSchemaValidator(module.character.schemaPath)
    })
  );

  return sink.diagnostics;
}
