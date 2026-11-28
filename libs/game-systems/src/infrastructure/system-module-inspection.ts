import { fileURLToPath } from 'node:url';
import type { AdvancementDerivedStateProviderRegistry } from '@storywarden/characters';
import { compendiumRecordSchema, rulesSectionSchema } from '@storywarden/rules';
import {
  createModuleDiagnostic,
  hasModuleErrors,
  ModuleDiagnosticsSink,
  type ModuleDiagnostic
} from '../domain/module-diagnostics';
import type { LoadedSystemModule, ModuleManifest } from '../application/system-module.types';
import { loadAdvancementDerivedActorStateSection } from './system-module-inspection/advancement-derived-state-section';
import {
  loadCharacterDocumentSections,
  loadCharacterStateSection
} from './system-module-inspection/character-sections';
import { loadCompendiumSection } from './system-module-inspection/compendium-section';
import {
  loadCadenceSection,
  loadNarrativeSection,
  loadResolutionSection,
  resolveCadenceDefinitionsPath,
  resolveNarrativeDefinitionsPath
} from './system-module-inspection/definition-sections';
import {
  loadTemplatesSection,
  resolvePromptsRoot
} from './system-module-inspection/directory-sections';
import { validateModuleManifest } from './system-module-inspection/manifest';
import { validateLoadedModuleIntegrity } from './system-module-inspection/module-integrity';
import { loadRuleDocuments } from './system-module-inspection/rule-documents';

export type SystemModuleInspection = {
  rootDir: string;
  diagnostics: ModuleDiagnostic[];
  module?: LoadedSystemModule;
};

type ModuleSections = ReturnType<typeof loadModuleSections>;

/** Resolves and loads every manifest section. The call order fixes the diagnostics order. */
function loadModuleSections(
  manifest: ModuleManifest,
  sink: ModuleDiagnosticsSink,
  advancementProviders: AdvancementDerivedStateProviderRegistry
) {
  const { characterSchemaPath, characterCreationPath } = loadCharacterDocumentSections(
    manifest,
    sink
  );
  const stateDefinitions = loadCharacterStateSection(manifest, sink);
  const promptsRoot = resolvePromptsRoot(manifest, sink);
  const advancementDerivedActorState = loadAdvancementDerivedActorStateSection(
    manifest,
    sink,
    advancementProviders
  );
  const resolution = loadResolutionSection(manifest, sink);
  const cadenceDefinitions = resolveCadenceDefinitionsPath(manifest, sink);
  const narrativeDefinitions = resolveNarrativeDefinitionsPath(manifest, sink);
  const cadence = loadCadenceSection(manifest, cadenceDefinitions, sink);
  const templates = loadTemplatesSection(manifest, sink);
  const narrative = loadNarrativeSection(manifest, narrativeDefinitions, sink);
  const compendium = loadCompendiumSection(manifest, sink);
  const rules = loadRuleDocuments(sink, manifest.rules);

  return {
    characterSchemaPath,
    characterCreationPath,
    stateDefinitions,
    promptsRoot,
    advancementDerivedActorState,
    resolution,
    cadence,
    templates,
    narrative,
    compendium,
    rules
  };
}

function validateSectionIntegrity(
  manifest: ModuleManifest,
  sections: ModuleSections,
  sink: ModuleDiagnosticsSink
) {
  const { stateDefinitions, resolution, cadence, compendium, rules } = sections;

  validateLoadedModuleIntegrity({
    sink,
    resourcesFile: manifest.schema.resources,
    effectsFile: manifest.schema.effects,
    resources: stateDefinitions?.resources ?? null,
    effects: stateDefinitions?.effects ?? null,
    resolution: resolution
      ? {
          profiles: resolution.profiles,
          profilesFile: manifest.resolution?.profiles ?? 'resolution/profiles.yaml'
        }
      : undefined,
    cadence: cadence
      ? {
          definitions: cadence.definitions,
          definitionsFile: manifest.cadence?.definitions ?? 'cadence/definitions.yaml'
        }
      : undefined,
    compendium: compendium
      ? {
          bundle: compendium,
          definitionsFile: manifest.compendium?.definitions ?? 'compendium/definitions.yaml',
          sourcesFile: manifest.compendium?.sources ?? 'compendium/sources.yaml',
          recipeFile: manifest.compendium?.recipes ?? 'compendium/recipes.yaml'
        }
      : undefined,
    rules
  });
}

/**
 * Builds the runtime module once validation has found no errors. Rules and records were parsed
 * with the authored schemas, whose `linkedRules` accept any pack-scoped ref; they are parsed
 * again here with the runtime schemas, which accept only rules_section refs. Validation has
 * already reported every other kind, so that parse narrows the types and does not fail.
 */
function buildLoadedModule(
  manifest: ModuleManifest,
  rootDir: string,
  sections: ModuleSections,
  required: {
    characterSchemaPath: string;
    characterCreationPath: string;
    promptsRoot: string;
    stateDefinitions: NonNullable<ModuleSections['stateDefinitions']>;
  }
): LoadedSystemModule {
  const {
    templates,
    advancementDerivedActorState,
    resolution,
    cadence,
    narrative,
    compendium,
    rules
  } = sections;

  return {
    ...manifest,
    rootDir,
    promptsRoot: required.promptsRoot,
    character: {
      schemaPath: required.characterSchemaPath,
      creationPath: required.characterCreationPath,
      mappings: manifest.character.mappings,
      runtimeCollections: manifest.character.runtimeCollections
    },
    templates,
    advancementDerivedActorState: advancementDerivedActorState ?? undefined,
    resources: required.stateDefinitions.resources,
    effects: required.stateDefinitions.effects,
    resolution: resolution ?? undefined,
    cadence: cadence ?? undefined,
    narrative: narrative ?? undefined,
    compendium: compendium
      ? {
          definitionsPath: compendium.definitionsPath,
          sourcesPath: compendium.sourcesPath,
          recipePath: compendium.recipePath,
          recordPaths: compendium.recordPaths,
          definitions: compendium.definitions,
          sources: compendium.sources,
          records: compendium.records.map((record) => compendiumRecordSchema.parse(record)),
          recipes: compendium.recipes
        }
      : undefined,
    rules: rules.map((entry) => rulesSectionSchema.parse(entry.rule))
  };
}

/**
 * Validates the module at `root` and builds it when validation finds no errors. A module may name
 * only an advancement provider that `advancementProviders` has.
 */
export function inspectSystemModule(
  root: URL,
  advancementProviders: AdvancementDerivedStateProviderRegistry
): SystemModuleInspection {
  const rootDir = fileURLToPath(root);
  const diagnostics: ModuleDiagnostic[] = [];
  const manifest = validateModuleManifest(rootDir, diagnostics);

  if (!manifest) {
    return { rootDir, diagnostics };
  }

  const sink = new ModuleDiagnosticsSink(
    { rootDir, moduleId: manifest.id, moduleVersion: manifest.version },
    diagnostics
  );
  const sections = loadModuleSections(manifest, sink, advancementProviders);

  validateSectionIntegrity(manifest, sections, sink);

  const { characterSchemaPath, characterCreationPath, stateDefinitions, promptsRoot } = sections;

  if (hasModuleErrors(diagnostics)) {
    return {
      rootDir,
      diagnostics
    };
  }

  if (!characterSchemaPath || !characterCreationPath || !stateDefinitions || !promptsRoot) {
    return {
      rootDir,
      diagnostics: [
        ...diagnostics,
        createModuleDiagnostic({
          code: 'module_validation_incomplete',
          message: 'Module validation did not produce required runtime paths',
          rootDir,
          moduleId: manifest.id,
          moduleVersion: manifest.version
        })
      ]
    };
  }

  return {
    rootDir,
    diagnostics,
    module: buildLoadedModule(manifest, rootDir, sections, {
      characterSchemaPath,
      characterCreationPath,
      promptsRoot,
      stateDefinitions
    })
  };
}
