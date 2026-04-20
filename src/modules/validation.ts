import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Ajv } from 'ajv';
import YAML from 'yaml';
import { creationConfigSchema } from '../characters/creation-service.js';
import { createCharacterSchemaValidator } from '../characters/schema-validator.js';
import type { CadenceDefinitionsDocument } from '../cadence/types.js';
import { loadCadenceDefinitions } from '../cadence/definition-loader.js';
import { loadCharacterStateDefinitions } from '../character-state/definition-loader.js';
import type { EffectsDocument, ResourcesDocument } from '../character-state/types.js';
import { loadNarrativeDefinitions } from '../narrative-state/definition-loader.js';
import type { NarrativeDefinitionsDocument } from '../narrative-state/types.js';
import { loadResolutionProfiles } from '../resolution/profile-loader.js';
import type { ResolutionProfile } from '../resolution/types.js';
import { validateModuleExamples } from './examples.js';
import type { LoadedSystemModule, ModuleManifest, ModuleRule } from './types.js';
import {
  createModuleDiagnostic,
  hasModuleErrors,
  type ModuleDiagnostic
} from './diagnostics.js';
import { z } from 'zod';
import { moduleRuleSchema, rawModuleManifestSchema } from './types.js';

const ajv = new Ajv({ allErrors: true, strict: true });

type ModuleIdentity = {
  rootDir: string;
  moduleId?: string;
  moduleVersion?: string;
};

type PathKind = 'file' | 'directory';

function toMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function addDiagnostic(
  diagnostics: ModuleDiagnostic[],
  input: Omit<ModuleDiagnostic, 'severity'> & { severity?: 'error' | 'warning' }
) {
  diagnostics.push(
    createModuleDiagnostic({
      severity: input.severity,
      code: input.code,
      message: input.message,
      rootDir: input.rootDir,
      moduleId: input.moduleId,
      moduleVersion: input.moduleVersion,
      file: input.file,
      path: input.path,
      related: input.related
    })
  );
}

function addPathDiagnostic(
  diagnostics: ModuleDiagnostic[],
  identity: ModuleIdentity,
  code: string,
  message: string,
  relativePath: string
) {
  addDiagnostic(diagnostics, {
    code,
    message,
    rootDir: identity.rootDir,
    moduleId: identity.moduleId,
    moduleVersion: identity.moduleVersion,
    file: relativePath
  });
}

function normalizePathError(
  error: unknown,
  relativePath: string,
  description: string,
  kind: PathKind
) {
  const message = toMessage(error);

  if (
    message.includes('escapes module root') ||
    message.startsWith('Expected ') ||
    message.includes(relativePath)
  ) {
    return message;
  }

  return `Expected ${description} to resolve to a ${kind}: ${relativePath}`;
}

function resolveReadableModulePath(
  identity: ModuleIdentity,
  relativePath: string,
  kind: PathKind,
  description: string,
  diagnostics: ModuleDiagnostic[]
) {
  try {
    const rootRealPath = fs.realpathSync(identity.rootDir);
    const absolutePath = path.resolve(rootRealPath, relativePath);
    const relativeToLexicalRoot = path.relative(rootRealPath, absolutePath);

    if (
      relativeToLexicalRoot.startsWith('..') ||
      path.isAbsolute(relativeToLexicalRoot)
    ) {
      throw new Error(
        `Resolved module path "${relativePath}" escapes module root "${identity.rootDir}"`
      );
    }

    const resolvedPath = fs.realpathSync(absolutePath);
    const relativeToRoot = path.relative(rootRealPath, resolvedPath);

    if (relativeToRoot.startsWith('..') || path.isAbsolute(relativeToRoot)) {
      throw new Error(
        `Resolved module path "${relativePath}" escapes module root "${identity.rootDir}"`
      );
    }

    const stats = fs.statSync(resolvedPath);

    if (kind === 'file' && !stats.isFile()) {
      throw new Error(`Expected ${description} to resolve to a file: ${relativePath}`);
    }

    if (kind === 'directory' && !stats.isDirectory()) {
      throw new Error(
        `Expected ${description} to resolve to a directory: ${relativePath}`
      );
    }

    fs.accessSync(resolvedPath, fs.constants.R_OK);

    return resolvedPath;
  } catch (error) {
    const message = normalizePathError(error, relativePath, description, kind);
    addPathDiagnostic(
      diagnostics,
      identity,
      kind === 'file' ? 'module_file_invalid' : 'module_directory_invalid',
      message,
      relativePath
    );
    return null;
  }
}

function resolveOptionalReadableModulePath(
  identity: ModuleIdentity,
  relativePath: string,
  kind: PathKind,
  description: string,
  diagnostics: ModuleDiagnostic[]
) {
  try {
    const rootRealPath = fs.realpathSync(identity.rootDir);
    const absolutePath = path.resolve(rootRealPath, relativePath);

    if (!fs.existsSync(absolutePath)) {
      return null;
    }

    return resolveReadableModulePath(
      identity,
      relativePath,
      kind,
      description,
      diagnostics
    );
  } catch {
    return null;
  }
}

function parseYamlDocument(pathname: string) {
  return YAML.parse(fs.readFileSync(pathname, 'utf8'));
}

function validateCharacterSchemaDocument(
  identity: ModuleIdentity,
  characterSchemaPath: string,
  relativePath: string,
  diagnostics: ModuleDiagnostic[]
) {
  try {
    ajv.compile(parseYamlDocument(characterSchemaPath));
  } catch (error) {
    addPathDiagnostic(
      diagnostics,
      identity,
      'module_character_schema_invalid',
      `Invalid schema.character JSON Schema at ${characterSchemaPath}: ${toMessage(error)}`,
      relativePath
    );
  }
}

function validateCharacterCreationDocument(
  identity: ModuleIdentity,
  characterCreationPath: string,
  relativePath: string,
  diagnostics: ModuleDiagnostic[]
) {
  let creationDocument: unknown;

  try {
    creationDocument = parseYamlDocument(characterCreationPath);
  } catch (error) {
    addPathDiagnostic(
      diagnostics,
      identity,
      'module_character_creation_invalid',
      `Invalid character.creation YAML at ${characterCreationPath}: ${toMessage(error)}`,
      relativePath
    );
    return;
  }

  try {
    creationConfigSchema.parse(creationDocument);
  } catch (error) {
    addPathDiagnostic(
      diagnostics,
      identity,
      'module_character_creation_invalid',
      `Invalid character.creation document at ${characterCreationPath}: ${toMessage(error)}`,
      relativePath
    );
  }
}

function validateRawManifest(
  rootDir: string,
  diagnostics: ModuleDiagnostic[]
): RawModuleManifest | null {
  const manifestPath = path.join(rootDir, 'module.yaml');

  try {
    const manifest = rawModuleManifestSchema.parse(
      parseYamlDocument(manifestPath)
    );

    if (manifest.extensions.mode !== 'declarative') {
      addDiagnostic(diagnostics, {
        code: 'module_extension_mode_unsupported',
        message: `Unsupported module extension mode: ${manifest.extensions.mode}`,
        rootDir,
        moduleId: manifest.id,
        moduleVersion: manifest.version,
        file: 'module.yaml',
        path: 'extensions.mode'
      });
    }

    if (!manifest.supportedLocales.includes(manifest.defaultLocale)) {
      addDiagnostic(diagnostics, {
        code: 'module_default_locale_invalid',
        message: 'defaultLocale must be included in supportedLocales',
        rootDir,
        moduleId: manifest.id,
        moduleVersion: manifest.version,
        file: 'module.yaml',
        path: 'defaultLocale'
      });
    }

    return manifest;
  } catch (error) {
    addDiagnostic(diagnostics, {
      code: 'module_manifest_invalid',
      message: `Invalid module manifest at ${manifestPath}: ${toMessage(error)}`,
      rootDir,
      file: 'module.yaml'
    });
    return null;
  }
}

type LoadedRuleDocument = {
  rule: ModuleRule;
  relativePath: string;
};

function loadRuleDocuments(
  identity: ModuleIdentity,
  rules: string[],
  diagnostics: ModuleDiagnostic[]
) {
  const loadedRules: LoadedRuleDocument[] = [];

  for (const [index, relativePath] of rules.entries()) {
    const resolvedPath = resolveReadableModulePath(
      identity,
      relativePath,
      'file',
      `rules[${index}]`,
      diagnostics
    );

    if (!resolvedPath) {
      continue;
    }

    try {
      loadedRules.push({
        rule: moduleRuleSchema.parse(parseYamlDocument(resolvedPath)),
        relativePath
      });
    } catch (error) {
      addPathDiagnostic(
        diagnostics,
        identity,
        'module_rule_invalid',
        `Invalid rule document at ${resolvedPath}: ${toMessage(error)}`,
        relativePath
      );
    }
  }

  return loadedRules;
}

function addRuleDuplicateIssue(
  diagnostics: ModuleDiagnostic[],
  identity: ModuleIdentity,
  duplicate: LoadedRuleDocument,
  first: LoadedRuleDocument
) {
  addDiagnostic(diagnostics, {
    code: 'module_rule_invalid',
    message: `Duplicate rule id "${duplicate.rule.id}"`,
    rootDir: identity.rootDir,
    moduleId: identity.moduleId,
    moduleVersion: identity.moduleVersion,
    file: duplicate.relativePath,
    path: 'id',
    related: [
      {
        rootDir: identity.rootDir,
        moduleId: identity.moduleId,
        moduleVersion: identity.moduleVersion,
        file: first.relativePath,
        path: 'id',
        message: 'First declaration'
      }
    ]
  });
}

function validateLoadedModuleIntegrity(input: {
  identity: ModuleIdentity;
  resourcesFile: string;
  effectsFile: string;
  resources: ResourcesDocument | null;
  effects: EffectsDocument | null;
  resolution?: {
    profiles: ResolutionProfile[];
    profilesFile: string;
  } | null;
  cadence?: {
    definitions: CadenceDefinitionsDocument;
    definitionsFile: string;
  } | null;
  narrative?: {
    definitions: NarrativeDefinitionsDocument;
    definitionsFile: string;
  } | null;
  rules: LoadedRuleDocument[];
  diagnostics: ModuleDiagnostic[];
}) {
  const {
    identity,
    resources,
    effects,
    resolution,
    cadence,
    narrative,
    rules,
    diagnostics
  } = input;

  const counterIds = new Set(cadence?.definitions.counters.map((counter) => counter.id) ?? []);
  const resolutionProfileIds = new Set(
    resolution?.profiles.map((profile) => profile.id) ?? []
  );

  if (cadence?.definitions.initiative?.mode === 'profile') {
    const profileId = cadence.definitions.initiative.profileId;

    if (profileId && !resolutionProfileIds.has(profileId)) {
      addDiagnostic(diagnostics, {
        code: 'module_cadence_invalid',
        message: `initiative.profileId references unknown resolution profile id "${profileId}"`,
        rootDir: identity.rootDir,
        moduleId: identity.moduleId,
        moduleVersion: identity.moduleVersion,
        file: cadence.definitionsFile,
        path: 'initiative.profileId',
        related: resolution
          ? [
              {
                rootDir: identity.rootDir,
                moduleId: identity.moduleId,
                moduleVersion: identity.moduleVersion,
                file: resolution.profilesFile,
                message: 'Resolution profiles are declared here'
              }
            ]
          : undefined
      });
    }
  }

  if (resources) {
    const recoveryIds = new Set(resources.recoveries.map((recovery) => recovery.id));

    cadence?.definitions.restKinds.forEach((restKind, restKindIndex) => {
      restKind.completionRecoveries.forEach((recoveryId, recoveryIndex) => {
        if (!recoveryIds.has(recoveryId)) {
          addDiagnostic(diagnostics, {
            code: 'module_cadence_invalid',
            message: `unknown completion recovery id "${recoveryId}"`,
            rootDir: identity.rootDir,
            moduleId: identity.moduleId,
            moduleVersion: identity.moduleVersion,
            file: cadence?.definitionsFile ?? 'cadence/definitions.yaml',
            path: `restKinds[${restKindIndex}].completionRecoveries[${recoveryIndex}]`,
            related: [
              {
                rootDir: identity.rootDir,
                moduleId: identity.moduleId,
                moduleVersion: identity.moduleVersion,
                file: input.resourcesFile,
                message: 'Recoveries are declared here'
              }
            ]
          });
        }
      });
    });
  }

  if (effects) {
    effects.effects.forEach((effect, effectIndex) => {
      if (effect.duration.kind === 'step_count' && !counterIds.has(effect.duration.counter)) {
        addDiagnostic(diagnostics, {
          code: 'module_cadence_invalid',
          message: `step_count duration references unknown cadence counter id "${effect.duration.counter}"`,
          rootDir: identity.rootDir,
          moduleId: identity.moduleId,
          moduleVersion: identity.moduleVersion,
          file: input.effectsFile,
          path: `effects[${effectIndex}].duration.counter`,
          related: cadence
            ? [
                {
                  rootDir: identity.rootDir,
                  moduleId: identity.moduleId,
                  moduleVersion: identity.moduleVersion,
                  file: cadence.definitionsFile,
                  message: 'Cadence counters are declared here'
                }
              ]
            : undefined
        });
      }
    });
  }

  const seenRuleIds = new Map<string, LoadedRuleDocument>();

  rules.forEach((ruleDocument) => {
    const firstRule = seenRuleIds.get(ruleDocument.rule.id);

    if (firstRule) {
      addRuleDuplicateIssue(diagnostics, identity, ruleDocument, firstRule);
      return;
    }

    seenRuleIds.set(ruleDocument.rule.id, ruleDocument);
  });
}

export type SystemModuleInspection = {
  rootDir: string;
  diagnostics: ModuleDiagnostic[];
  module?: LoadedSystemModule;
};

export function inspectSystemModule(
  root: URL,
  options: { includeExamples?: boolean } = {}
): SystemModuleInspection {
  const rootDir = fileURLToPath(root);
  const diagnostics: ModuleDiagnostic[] = [];
  const manifest = validateRawManifest(rootDir, diagnostics);

  if (!manifest) {
    return { rootDir, diagnostics };
  }

  const identity: ModuleIdentity = {
    rootDir,
    moduleId: manifest.id,
    moduleVersion: manifest.version
  };

  const characterSchemaPath = resolveReadableModulePath(
    identity,
    manifest.schema.character,
    'file',
    'schema.character',
    diagnostics
  );

  if (characterSchemaPath) {
    validateCharacterSchemaDocument(
      identity,
      characterSchemaPath,
      manifest.schema.character,
      diagnostics
    );
  }

  const characterCreationPath = resolveReadableModulePath(
    identity,
    manifest.character.creation,
    'file',
    'character.creation',
    diagnostics
  );

  if (characterCreationPath) {
    validateCharacterCreationDocument(
      identity,
      characterCreationPath,
      manifest.character.creation,
      diagnostics
    );
  }

  const resourcesPath = resolveReadableModulePath(
    identity,
    manifest.schema.resources,
    'file',
    'schema.resources',
    diagnostics
  );

  const effectsPath = resolveReadableModulePath(
    identity,
    manifest.schema.effects,
    'file',
    'schema.effects',
    diagnostics
  );

  const stateDefinitions =
    resourcesPath && effectsPath
      ? (() => {
          try {
            return loadCharacterStateDefinitions({
              resourcesPath,
              effectsPath
            });
          } catch (error) {
            addDiagnostic(diagnostics, {
              code: 'module_character_state_invalid',
              message: `Invalid character state definitions at ${resourcesPath} and ${effectsPath}: ${toMessage(error)}`,
              rootDir,
              moduleId: manifest.id,
              moduleVersion: manifest.version,
              file: manifest.schema.resources,
              related: [
                {
                  rootDir,
                  moduleId: manifest.id,
                  moduleVersion: manifest.version,
                  file: manifest.schema.effects,
                  message: 'Effects schema loaded with the same character state bundle'
                }
              ]
            });
            return null;
          }
        })()
      : null;

  const promptsRoot = resolveReadableModulePath(
    identity,
    manifest.prompts.root,
    'directory',
    'prompts.root',
    diagnostics
  );

  const resolutionProfiles = manifest.resolution
    ? resolveReadableModulePath(
        identity,
        manifest.resolution.profiles,
        'file',
        'resolution.profiles',
        diagnostics
      )
    : null;

  const resolution =
    resolutionProfiles && manifest.resolution
      ? (() => {
          try {
            return {
              profilesPath: resolutionProfiles,
              profiles: loadResolutionProfiles(resolutionProfiles)
            };
          } catch (error) {
            addDiagnostic(diagnostics, {
              code: 'module_resolution_invalid',
              message: `Invalid resolution profiles at ${resolutionProfiles}: ${toMessage(error)}`,
              rootDir,
              moduleId: manifest.id,
              moduleVersion: manifest.version,
              file: manifest.resolution.profiles
            });
            return null;
          }
        })()
      : undefined;

  const cadenceDefinitions = manifest.cadence
    ? resolveReadableModulePath(
        identity,
        manifest.cadence.definitions,
        'file',
        'cadence.definitions',
        diagnostics
      )
    : null;

  const narrativeDefinitions = manifest.narrative
    ? resolveReadableModulePath(
        identity,
        manifest.narrative.definitions,
        'file',
        'narrative.definitions',
        diagnostics
      )
    : null;

  const cadence =
    cadenceDefinitions && manifest.cadence
      ? (() => {
          try {
            return {
              definitionsPath: cadenceDefinitions,
              definitions: loadCadenceDefinitions(cadenceDefinitions)
            };
          } catch (error) {
            addDiagnostic(diagnostics, {
              code: 'module_cadence_invalid',
              message: `Invalid cadence definitions at ${cadenceDefinitions}: ${toMessage(error)}`,
              rootDir,
              moduleId: manifest.id,
              moduleVersion: manifest.version,
              file: manifest.cadence.definitions
            });
            return null;
          }
        })()
      : undefined;

  const templates = manifest.templates
    ? (() => {
        const charactersRoot = resolveReadableModulePath(
          identity,
          manifest.templates.characters,
          'directory',
          'templates.characters',
          diagnostics
        );

        return charactersRoot
          ? {
              charactersRoot
            }
          : undefined;
      })()
    : undefined;

  const narrative =
    narrativeDefinitions && manifest.narrative
      ? (() => {
          try {
            return {
              definitionsPath: narrativeDefinitions,
              definitions: loadNarrativeDefinitions(narrativeDefinitions)
            };
          } catch (error) {
            addDiagnostic(diagnostics, {
              code: 'module_narrative_invalid',
              message: `Invalid narrative definitions at ${narrativeDefinitions}: ${toMessage(error)}`,
              rootDir,
              moduleId: manifest.id,
              moduleVersion: manifest.version,
              file: manifest.narrative.definitions
            });
            return null;
          }
        })()
      : undefined;

  const rules = loadRuleDocuments(identity, manifest.rules, diagnostics);

  validateLoadedModuleIntegrity({
    identity,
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
    narrative: narrative
      ? {
          definitions: narrative.definitions,
          definitionsFile: manifest.narrative?.definitions ?? 'narrative/definitions.yaml'
        }
      : undefined,
    rules,
    diagnostics
  });

  const exampleCharacterSchemaValidator =
    characterSchemaPath &&
    !diagnostics.some((diagnostic) => diagnostic.code === 'module_character_schema_invalid')
      ? createCharacterSchemaValidator(characterSchemaPath)
      : undefined;

  if (options.includeExamples) {
    const examplesDir = resolveOptionalReadableModulePath(
      identity,
      'examples',
      'directory',
      'examples',
      diagnostics
    );

    if (examplesDir) {
      const knownIds = {
        ruleIds: new Set(rules.map((rule) => rule.rule.id)),
        ...(stateDefinitions
          ? {
              resourceIds: new Set(
                stateDefinitions.resources.resources.map((resource) => resource.id)
              ),
              effectIds: new Set(
                stateDefinitions.effects.effects.map((effect) => effect.id)
              ),
              recoveryIds: new Set(
                stateDefinitions.resources.recoveries.map((recovery) => recovery.id)
              )
            }
          : {}),
        ...(resolution
          ? {
              profileIds: new Set(
                resolution.profiles.map((profile) => profile.id)
              )
            }
          : {}),
        ...(cadence
          ? {
              counterIds: new Set(
                cadence.definitions.counters.map((counter) => counter.id)
              ),
              travelPaceIds: new Set(
                cadence.definitions.travelPaces.map((pace) => pace.id)
              ),
              restKindIds: new Set(
                cadence.definitions.restKinds.map((restKind) => restKind.id)
              ),
              actionSlotIds: new Set(
                cadence.definitions.actionSlots.map((slot) => slot.id)
              )
            }
          : {})
      };

      diagnostics.push(
        ...validateModuleExamples({
          identity: {
            rootDir,
            moduleId: manifest.id,
            moduleVersion: manifest.version
          },
          knownIds,
          examplesDir,
          characterSchemaValidator: exampleCharacterSchemaValidator
        })
      );
    }
  }

  if (hasModuleErrors(diagnostics)) {
    return {
      rootDir,
      diagnostics
    };
  }

  if (!stateDefinitions || !promptsRoot) {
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
    module: {
      ...(manifest as ModuleManifest),
      rootDir,
      promptsRoot,
      character: {
        schemaPath: characterSchemaPath as string,
        creationPath: characterCreationPath as string,
        mappings: manifest.character.mappings
      },
      templates,
      resources: stateDefinitions.resources,
      effects: stateDefinitions.effects,
      resolution: resolution ?? undefined,
      cadence: cadence ?? undefined,
      narrative: narrative ?? undefined,
      rules: rules.map((entry) => entry.rule)
    }
  };
}
type RawModuleManifest = z.infer<typeof rawModuleManifestSchema>;
