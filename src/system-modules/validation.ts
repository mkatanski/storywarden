import { fileURLToPath } from 'node:url';
import { createCharacterSchemaValidator } from '#domains/actors/characters/schema-validator.js';
import { compendiumRecordSchema, rulesSectionSchema } from '#domains/rules/types.js';
import {
  createModuleDiagnostic,
  createModuleDiagnosticsSink,
  hasModuleErrors,
  type ModuleDiagnostic,
  type ModuleDiagnosticsSink
} from './diagnostics.js';
import type { LoadedSystemModule, ModuleManifest } from './types.js';
import { loadAdvancementDerivedActorStateSection } from './validation/advancement-derived-state-section.js';
import {
  loadCharacterDocumentSections,
  loadCharacterStateSection
} from './validation/character-sections.js';
import { loadCompendiumSection } from './validation/compendium-section.js';
import {
  loadCadenceSection,
  loadNarrativeSection,
  loadResolutionSection,
  resolveCadenceDefinitionsPath,
  resolveNarrativeDefinitionsPath
} from './validation/definition-sections.js';
import { loadTemplatesSection, resolvePromptsRoot } from './validation/directory-sections.js';
import { validateExamplesSection } from './validation/examples-section.js';
import { validateModuleManifest } from './validation/manifest.js';
import { validateLoadedModuleIntegrity } from './validation/module-integrity.js';
import { loadRuleDocuments } from './validation/rule-documents.js';

export type SystemModuleInspection = {
  rootDir: string;
  diagnostics: ModuleDiagnostic[];
  module?: LoadedSystemModule;
};

type ModuleSections = ReturnType<typeof loadModuleSections>;

/** Resolves and loads every manifest section. The call order fixes the diagnostics order. */
function loadModuleSections(manifest: ModuleManifest, sink: ModuleDiagnosticsSink) {
  const { characterSchemaPath, characterCreationPath } = loadCharacterDocumentSections(
    manifest,
    sink
  );
  const stateDefinitions = loadCharacterStateSection(manifest, sink);
  const promptsRoot = resolvePromptsRoot(manifest, sink);
  const advancementDerivedActorState = loadAdvancementDerivedActorStateSection(manifest, sink);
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

export function inspectSystemModule(
  root: URL,
  options: { includeExamples?: boolean } = {}
): SystemModuleInspection {
  const rootDir = fileURLToPath(root);
  const diagnostics: ModuleDiagnostic[] = [];
  const manifest = validateModuleManifest(rootDir, diagnostics);

  if (!manifest) {
    return { rootDir, diagnostics };
  }

  const sink = createModuleDiagnosticsSink(
    { rootDir, moduleId: manifest.id, moduleVersion: manifest.version },
    diagnostics
  );
  const sections = loadModuleSections(manifest, sink);

  validateSectionIntegrity(manifest, sections, sink);

  const { characterSchemaPath, characterCreationPath, stateDefinitions, promptsRoot } = sections;

  if (options.includeExamples) {
    validateExamplesSection(sink, {
      rules: sections.rules,
      stateDefinitions,
      resolution: sections.resolution,
      cadence: sections.cadence,
      characterSchemaValidator:
        characterSchemaPath &&
        !diagnostics.some((diagnostic) => diagnostic.code === 'module_character_schema_invalid')
          ? createCharacterSchemaValidator(characterSchemaPath)
          : undefined
    });
  }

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
