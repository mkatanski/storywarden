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
import { loadAdvancementDerivedActorStateConfig } from '../advancement-derived-state/config-loader.js';
import { hasAdvancementDerivedStateProvider } from '../advancement-derived-state/provider-registry.js';
import { loadNarrativeDefinitions } from '../narrative-state/definition-loader.js';
import type { NarrativeDefinitionsDocument } from '../narrative-state/types.js';
import { loadResolutionProfiles } from '../resolution/profile-loader.js';
import type { ResolutionProfile } from '../resolution/types.js';
import {
  loadCompendiumBundle,
  type LoadedCompendiumRecordEntry
} from '../rules/definition-loader.js';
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

function formatZodIssues(error: z.ZodError) {
  return error.issues
    .map((issue) => {
      const issuePath = issue.path.length > 0 ? issue.path.join('.') : '/';
      return `${issuePath}: ${issue.message}`;
    })
    .join('; ');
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
  diagnostics: ModuleDiagnostic[],
  failureCode?: string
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
      failureCode ?? (kind === 'file' ? 'module_file_invalid' : 'module_directory_invalid'),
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

function parseYamlDocuments(pathname: string) {
  return YAML.parseAllDocuments(fs.readFileSync(pathname, 'utf8')).map((document) =>
    document.toJS()
  );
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
      message: `Invalid module manifest at ${manifestPath}: ${error instanceof z.ZodError ? formatZodIssues(error) : toMessage(error)}`,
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

type LoadedCompendiumBundle = NonNullable<LoadedSystemModule['compendium']>;
type LoadedCompendiumValidationBundle = LoadedCompendiumBundle & {
  recordEntries: LoadedCompendiumRecordEntry[];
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
      for (const ruleDocument of parseYamlDocuments(resolvedPath)) {
        loadedRules.push({
          rule: moduleRuleSchema.parse(ruleDocument),
          relativePath
        });
      }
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

function addCompendiumRecordDuplicateIssue(
  diagnostics: ModuleDiagnostic[],
  identity: ModuleIdentity,
  duplicate: {
    ref: string;
    file: string;
    recordIndex: number;
  },
  first: {
    file: string;
    recordIndex: number;
  }
) {
  addDiagnostic(diagnostics, {
    code: 'module_compendium_invalid',
    message: `Duplicate compendium record id "${duplicate.ref}"`,
    rootDir: identity.rootDir,
    moduleId: identity.moduleId,
    moduleVersion: identity.moduleVersion,
    file: duplicate.file,
    path: `records[${duplicate.recordIndex}].id`,
    related: [
      {
        rootDir: identity.rootDir,
        moduleId: identity.moduleId,
        moduleVersion: identity.moduleVersion,
        file: first.file,
        path: `records[${first.recordIndex}].id`,
        message: 'First declaration'
      }
    ]
  });
}

function addCompendiumRecipeDuplicateIssue(
  diagnostics: ModuleDiagnostic[],
  identity: ModuleIdentity,
  recipeFile: string,
  duplicate: {
    id: string;
    recipeIndex: number;
  },
  first: {
    recipeIndex: number;
  }
) {
  addDiagnostic(diagnostics, {
    code: 'module_compendium_invalid',
    message: `Duplicate play bundle recipe id "${duplicate.id}"`,
    rootDir: identity.rootDir,
    moduleId: identity.moduleId,
    moduleVersion: identity.moduleVersion,
    file: recipeFile,
    path: `recipes[${duplicate.recipeIndex}].id`,
    related: [
      {
        rootDir: identity.rootDir,
        moduleId: identity.moduleId,
        moduleVersion: identity.moduleVersion,
        file: recipeFile,
        path: `recipes[${first.recipeIndex}].id`,
        message: 'First declaration'
      }
    ]
  });
}

function validateLoadedCompendiumIntegrity(input: {
  identity: ModuleIdentity;
  compendium: LoadedCompendiumValidationBundle;
  ruleIds: Set<string>;
  definitionsFile: string;
  sourcesFile: string;
  recipeFile: string;
  diagnostics: ModuleDiagnostic[];
}) {
  const {
    identity,
    compendium,
    ruleIds,
    definitionsFile,
    sourcesFile,
    recipeFile,
    diagnostics
  } = input;
  const kindDefinitions = new Map(
    compendium.definitions.kinds.map((kindDefinition) => [kindDefinition.id, kindDefinition])
  );
  const relationshipDefinitions = new Map(
    compendium.definitions.relationshipKinds.map((relationshipKind) => [
      relationshipKind.id,
      relationshipKind
    ])
  );
  const declaredKinds = new Set(kindDefinitions.keys());
  const declaredRelationshipKinds = new Set(relationshipDefinitions.keys());
  const knownSourceIds = new Set(
    compendium.sources.sources.map((sourceDefinition) => sourceDefinition.id)
  );
  const knownRefs = new Set(
    compendium.records.map((record) => `${record.kind}:${record.id}`)
  );

  function recordLocation(recordIndex: number) {
    const entry = compendium.recordEntries[recordIndex];

    return {
      file: entry?.sourceFile ?? definitionsFile,
      recordIndex: entry?.recordIndex ?? recordIndex
    };
  }

  const seenRecordRefs = new Map<
    string,
    {
      file: string;
      recordIndex: number;
    }
  >();

  compendium.records.forEach((record, recordIndex) => {
    const location = recordLocation(recordIndex);
    const recordRef = `${record.kind}:${record.id}`;
    const firstDeclaration = seenRecordRefs.get(recordRef);

    if (firstDeclaration) {
      addCompendiumRecordDuplicateIssue(
        diagnostics,
        identity,
        {
          ref: recordRef,
          file: location.file,
          recordIndex: location.recordIndex
        },
        firstDeclaration
      );
      return;
    }

    seenRecordRefs.set(recordRef, location);
  });

  compendium.records.forEach((record, recordIndex) => {
    const location = recordLocation(recordIndex);

    if (!declaredKinds.has(record.kind)) {
      addDiagnostic(diagnostics, {
        code: 'module_compendium_invalid',
        message: `Record "${record.kind}:${record.id}" uses undeclared kind "${record.kind}"`,
        rootDir: identity.rootDir,
        moduleId: identity.moduleId,
        moduleVersion: identity.moduleVersion,
        file: location.file,
        path: `records[${location.recordIndex}].kind`,
        related: [
          {
            rootDir: identity.rootDir,
            moduleId: identity.moduleId,
            moduleVersion: identity.moduleVersion,
            file: definitionsFile,
            message: 'Declared compendium kinds are defined here'
          }
        ]
      });
    }

    const kindDefinition = kindDefinitions.get(record.kind);
    const allowedFacetKeys = new Set(kindDefinition?.filterableFacetKeys ?? []);

    record.facets.forEach((facet, facetIndex) => {
      if (!kindDefinition || allowedFacetKeys.has(facet.key)) {
        return;
      }

      addDiagnostic(diagnostics, {
        code: 'module_compendium_invalid',
        message: `Record "${record.kind}:${record.id}" uses undeclared facet key "${facet.key}" for kind "${record.kind}"`,
        rootDir: identity.rootDir,
        moduleId: identity.moduleId,
        moduleVersion: identity.moduleVersion,
        file: location.file,
        path: `records[${location.recordIndex}].facets[${facetIndex}].key`,
        related: [
          {
            rootDir: identity.rootDir,
            moduleId: identity.moduleId,
            moduleVersion: identity.moduleVersion,
            file: definitionsFile,
            message: 'Allowed facet keys are declared on compendium kinds here'
          }
        ]
      });
    });

    record.linkedRules.forEach((linkedRule, linkedRuleIndex) => {
      if (linkedRule.kind === 'rules_section' && ruleIds.has(linkedRule.id)) {
        return;
      }

      addDiagnostic(diagnostics, {
        code: 'module_compendium_invalid',
        message: `Record "${record.kind}:${record.id}" references unknown linked rule "${linkedRule.id}"`,
        rootDir: identity.rootDir,
        moduleId: identity.moduleId,
        moduleVersion: identity.moduleVersion,
        file: location.file,
        path: `records[${location.recordIndex}].linkedRules[${linkedRuleIndex}]`,
        related: [
          {
            rootDir: identity.rootDir,
            moduleId: identity.moduleId,
            moduleVersion: identity.moduleVersion,
            file: definitionsFile,
            message: 'Rules must stay scoped to this module pack'
          }
        ]
      });
    });

    record.source.forEach((sourceAttribution, sourceIndex) => {
      if (knownSourceIds.has(sourceAttribution.sourceId)) {
        return;
      }

      addDiagnostic(diagnostics, {
        code: 'module_compendium_invalid',
        message: `Record "${record.kind}:${record.id}" references unknown source id "${sourceAttribution.sourceId}"`,
        rootDir: identity.rootDir,
        moduleId: identity.moduleId,
        moduleVersion: identity.moduleVersion,
        file: location.file,
        path: `records[${location.recordIndex}].source[${sourceIndex}].sourceId`,
        related: [
          {
            rootDir: identity.rootDir,
            moduleId: identity.moduleId,
            moduleVersion: identity.moduleVersion,
            file: sourcesFile,
            message: 'Compendium sources are declared here'
          }
        ]
      });
    });

    record.relationships.forEach((relationship, relationshipIndex) => {
      const relationshipDefinition = relationshipDefinitions.get(relationship.kind);

      if (!declaredRelationshipKinds.has(relationship.kind)) {
        addDiagnostic(diagnostics, {
          code: 'module_compendium_invalid',
          message: `Record "${record.kind}:${record.id}" uses undeclared relationship kind "${relationship.kind}"`,
          rootDir: identity.rootDir,
          moduleId: identity.moduleId,
          moduleVersion: identity.moduleVersion,
          file: location.file,
          path: `records[${location.recordIndex}].relationships[${relationshipIndex}].kind`,
          related: [
            {
              rootDir: identity.rootDir,
              moduleId: identity.moduleId,
              moduleVersion: identity.moduleVersion,
              file: definitionsFile,
              message: 'Relationship kinds are declared here'
            }
          ]
        });
      }

      if (
        kindDefinition &&
        !kindDefinition.relationshipKinds.includes(relationship.kind)
      ) {
        addDiagnostic(diagnostics, {
          code: 'module_compendium_invalid',
          message: `Record "${record.kind}:${record.id}" uses relationship kind "${relationship.kind}" not allowed for source kind "${record.kind}"`,
          rootDir: identity.rootDir,
          moduleId: identity.moduleId,
          moduleVersion: identity.moduleVersion,
          file: location.file,
          path: `records[${location.recordIndex}].relationships[${relationshipIndex}].kind`,
          related: [
            {
              rootDir: identity.rootDir,
              moduleId: identity.moduleId,
              moduleVersion: identity.moduleVersion,
              file: definitionsFile,
              message: 'Per-kind allowed relationship kinds are declared here'
            }
          ]
        });
      }

      if (
        relationshipDefinition &&
        !relationshipDefinition.sourceKinds.includes(record.kind)
      ) {
        addDiagnostic(diagnostics, {
          code: 'module_compendium_invalid',
          message: `Relationship kind "${relationship.kind}" does not allow source kind "${record.kind}"`,
          rootDir: identity.rootDir,
          moduleId: identity.moduleId,
          moduleVersion: identity.moduleVersion,
          file: location.file,
          path: `records[${location.recordIndex}].relationships[${relationshipIndex}].kind`,
          related: [
            {
              rootDir: identity.rootDir,
              moduleId: identity.moduleId,
              moduleVersion: identity.moduleVersion,
              file: definitionsFile,
              message: 'Relationship kind sourceKinds are declared here'
            }
          ]
        });
      }

      if (
        relationshipDefinition &&
        !relationshipDefinition.targetKinds.includes(relationship.target.kind)
      ) {
        addDiagnostic(diagnostics, {
          code: 'module_compendium_invalid',
          message: `Relationship kind "${relationship.kind}" does not allow target kind "${relationship.target.kind}"`,
          rootDir: identity.rootDir,
          moduleId: identity.moduleId,
          moduleVersion: identity.moduleVersion,
          file: location.file,
          path: `records[${location.recordIndex}].relationships[${relationshipIndex}].target.kind`,
          related: [
            {
              rootDir: identity.rootDir,
              moduleId: identity.moduleId,
              moduleVersion: identity.moduleVersion,
              file: definitionsFile,
              message: 'Relationship kind targetKinds are declared here'
            }
          ]
        });
      }

      const qualifierDefinitions = new Map(
        relationshipDefinition?.qualifierKeys.map((qualifier) => [
          qualifier.key,
          qualifier
        ]) ?? []
      );

      relationship.qualifiers.forEach((qualifier, qualifierIndex) => {
        const qualifierDefinition = qualifierDefinitions.get(qualifier.key);

        if (!qualifierDefinition) {
          addDiagnostic(diagnostics, {
            code: 'module_compendium_invalid',
            message: `Relationship kind "${relationship.kind}" uses undeclared qualifier key "${qualifier.key}"`,
            rootDir: identity.rootDir,
            moduleId: identity.moduleId,
            moduleVersion: identity.moduleVersion,
            file: location.file,
            path: `records[${location.recordIndex}].relationships[${relationshipIndex}].qualifiers[${qualifierIndex}].key`,
            related: [
              {
                rootDir: identity.rootDir,
                moduleId: identity.moduleId,
                moduleVersion: identity.moduleVersion,
                file: definitionsFile,
                message: 'Declared qualifier keys are defined on relationship kinds here'
              }
            ]
          });
          return;
        }

        if (qualifierDefinition.type === qualifier.type) {
          return;
        }

        addDiagnostic(diagnostics, {
          code: 'module_compendium_invalid',
          message: `Relationship qualifier "${qualifier.key}" expected type "${qualifierDefinition.type}" but received "${qualifier.type}"`,
          rootDir: identity.rootDir,
          moduleId: identity.moduleId,
          moduleVersion: identity.moduleVersion,
          file: location.file,
          path: `records[${location.recordIndex}].relationships[${relationshipIndex}].qualifiers[${qualifierIndex}].type`,
          related: [
            {
              rootDir: identity.rootDir,
              moduleId: identity.moduleId,
              moduleVersion: identity.moduleVersion,
              file: definitionsFile,
              message: 'Qualifier key types are declared here'
            }
          ]
        });
      });

      if (relationship.target.kind === 'rules_section') {
        if (!ruleIds.has(relationship.target.id)) {
          addDiagnostic(diagnostics, {
            code: 'module_compendium_invalid',
            message: `Record "${record.kind}:${record.id}" references unknown rules section target "${relationship.target.id}"`,
            rootDir: identity.rootDir,
            moduleId: identity.moduleId,
            moduleVersion: identity.moduleVersion,
            file: location.file,
            path: `records[${location.recordIndex}].relationships[${relationshipIndex}].target`,
            related: [
              {
                rootDir: identity.rootDir,
                moduleId: identity.moduleId,
                moduleVersion: identity.moduleVersion,
                file: definitionsFile,
                message: 'Rules relationships must resolve inside this module'
              }
            ]
          });
        }

        return;
      }

      if (!declaredKinds.has(relationship.target.kind)) {
        addDiagnostic(diagnostics, {
          code: 'module_compendium_invalid',
          message: `Record "${record.kind}:${record.id}" references undeclared target kind "${relationship.target.kind}"`,
          rootDir: identity.rootDir,
          moduleId: identity.moduleId,
          moduleVersion: identity.moduleVersion,
          file: location.file,
          path: `records[${location.recordIndex}].relationships[${relationshipIndex}].target.kind`,
          related: [
            {
              rootDir: identity.rootDir,
              moduleId: identity.moduleId,
              moduleVersion: identity.moduleVersion,
              file: definitionsFile,
              message: 'Declared compendium kinds are defined here'
            }
          ]
        });
        return;
      }

      const targetRef = `${relationship.target.kind}:${relationship.target.id}`;

      if (knownRefs.has(targetRef)) {
        return;
      }

      addDiagnostic(diagnostics, {
        code: 'module_compendium_invalid',
        message: `Record "${record.kind}:${record.id}" references unknown compendium target "${targetRef}"`,
        rootDir: identity.rootDir,
        moduleId: identity.moduleId,
        moduleVersion: identity.moduleVersion,
        file: location.file,
        path: `records[${location.recordIndex}].relationships[${relationshipIndex}].target`,
        related: [
          {
            rootDir: identity.rootDir,
            moduleId: identity.moduleId,
            moduleVersion: identity.moduleVersion,
            file: recipeFile,
            message: 'Recipes can only traverse records declared in this module pack'
          }
        ]
      });
    });
  });

  const seenRecipeIds = new Map<string, { recipeIndex: number }>();

  compendium.recipes.forEach((recipe, recipeIndex) => {
    const firstRecipe = seenRecipeIds.get(recipe.id);

    if (firstRecipe) {
      addCompendiumRecipeDuplicateIssue(
        diagnostics,
        identity,
        recipeFile,
        {
          id: recipe.id,
          recipeIndex
        },
        firstRecipe
      );
    } else {
      seenRecipeIds.set(recipe.id, { recipeIndex });
    }

    recipe.seedKinds.forEach((seedKind, seedKindIndex) => {
      if (declaredKinds.has(seedKind)) {
        return;
      }

      addDiagnostic(diagnostics, {
        code: 'module_compendium_invalid',
        message: `Recipe "${recipe.id}" references undeclared seed kind "${seedKind}"`,
        rootDir: identity.rootDir,
        moduleId: identity.moduleId,
        moduleVersion: identity.moduleVersion,
        file: recipeFile,
        path: `recipes[${recipeIndex}].seedKinds[${seedKindIndex}]`,
        related: [
          {
            rootDir: identity.rootDir,
            moduleId: identity.moduleId,
            moduleVersion: identity.moduleVersion,
            file: definitionsFile,
            message: 'Declared compendium kinds are defined here'
          }
        ]
      });
    });

    recipe.relationshipKinds.forEach((relationshipKind, relationshipKindIndex) => {
      if (declaredRelationshipKinds.has(relationshipKind)) {
        return;
      }

      addDiagnostic(diagnostics, {
        code: 'module_compendium_invalid',
        message: `Recipe "${recipe.id}" references undeclared relationship kind "${relationshipKind}"`,
        rootDir: identity.rootDir,
        moduleId: identity.moduleId,
        moduleVersion: identity.moduleVersion,
        file: recipeFile,
        path: `recipes[${recipeIndex}].relationshipKinds[${relationshipKindIndex}]`,
        related: [
          {
            rootDir: identity.rootDir,
            moduleId: identity.moduleId,
            moduleVersion: identity.moduleVersion,
            file: definitionsFile,
            message: 'Declared relationship kinds are defined here'
          }
        ]
      });
    });
  });
}

function validateLoadedRuleIntegrity(input: {
  identity: ModuleIdentity;
  rules: LoadedRuleDocument[];
  compendium?: {
    bundle: LoadedCompendiumValidationBundle;
    definitionsFile: string;
    sourcesFile: string;
    recipeFile: string;
  } | null;
  diagnostics: ModuleDiagnostic[];
}) {
  const { identity, rules, compendium, diagnostics } = input;
  const ruleIds = new Set(rules.map((ruleDocument) => ruleDocument.rule.id));
  const knownSourceIds = new Set(
    compendium?.bundle.sources.sources.map((sourceDefinition) => sourceDefinition.id) ?? []
  );
  const kindDefinitions = new Map(
    compendium?.bundle.definitions.kinds.map((kindDefinition) => [
      kindDefinition.id,
      kindDefinition
    ]) ?? []
  );
  const relationshipDefinitions = new Map(
    compendium?.bundle.definitions.relationshipKinds.map((relationshipKind) => [
      relationshipKind.id,
      relationshipKind
    ]) ?? []
  );
  const declaredKinds = new Set(kindDefinitions.keys());
  const declaredRelationshipKinds = new Set(relationshipDefinitions.keys());
  const knownRefs = new Set(
    compendium?.bundle.records.map((record) => `${record.kind}:${record.id}`) ?? []
  );

  rules.forEach((ruleDocument) => {
    const rule = ruleDocument.rule;

    if (compendium) {
      rule.source.forEach((sourceAttribution, sourceIndex) => {
        if (knownSourceIds.has(sourceAttribution.sourceId)) {
          return;
        }

        addDiagnostic(diagnostics, {
          code: 'module_rule_invalid',
          message: `Rule "${rule.id}" references unknown source id "${sourceAttribution.sourceId}"`,
          rootDir: identity.rootDir,
          moduleId: identity.moduleId,
          moduleVersion: identity.moduleVersion,
          file: ruleDocument.relativePath,
          path: `source[${sourceIndex}].sourceId`,
          related: [
            {
              rootDir: identity.rootDir,
              moduleId: identity.moduleId,
              moduleVersion: identity.moduleVersion,
              file: compendium.sourcesFile,
              message: 'Compendium sources are declared here'
            }
          ]
        });
      });
    }

    rule.linkedRules.forEach((linkedRule, linkedRuleIndex) => {
      if (linkedRule.kind !== 'rules_section' || ruleIds.has(linkedRule.id)) {
        return;
      }

      addDiagnostic(diagnostics, {
        code: 'module_rule_invalid',
        message: `Rule "${rule.id}" references unknown linked rule "${linkedRule.id}"`,
        rootDir: identity.rootDir,
        moduleId: identity.moduleId,
        moduleVersion: identity.moduleVersion,
        file: ruleDocument.relativePath,
        path: `linkedRules[${linkedRuleIndex}]`
      });
    });

    if (!compendium) {
      return;
    }

    rule.relationships.forEach((relationship, relationshipIndex) => {
      const relationshipDefinition = relationshipDefinitions.get(relationship.kind);

      if (!declaredRelationshipKinds.has(relationship.kind)) {
        addDiagnostic(diagnostics, {
          code: 'module_rule_invalid',
          message: `Rule "${rule.id}" uses undeclared relationship kind "${relationship.kind}"`,
          rootDir: identity.rootDir,
          moduleId: identity.moduleId,
          moduleVersion: identity.moduleVersion,
          file: ruleDocument.relativePath,
          path: `relationships[${relationshipIndex}].kind`,
          related: [
            {
              rootDir: identity.rootDir,
              moduleId: identity.moduleId,
              moduleVersion: identity.moduleVersion,
              file: compendium.definitionsFile,
              message: 'Relationship kinds are declared here'
            }
          ]
        });
      }

      if (
        relationshipDefinition &&
        !relationshipDefinition.sourceKinds.includes('rules_section')
      ) {
        addDiagnostic(diagnostics, {
          code: 'module_rule_invalid',
          message: `Relationship kind "${relationship.kind}" does not allow source kind "rules_section"`,
          rootDir: identity.rootDir,
          moduleId: identity.moduleId,
          moduleVersion: identity.moduleVersion,
          file: ruleDocument.relativePath,
          path: `relationships[${relationshipIndex}].kind`,
          related: [
            {
              rootDir: identity.rootDir,
              moduleId: identity.moduleId,
              moduleVersion: identity.moduleVersion,
              file: compendium.definitionsFile,
              message: 'Relationship kind sourceKinds are declared here'
            }
          ]
        });
      }

      if (
        relationshipDefinition &&
        !relationshipDefinition.targetKinds.includes(relationship.target.kind)
      ) {
        addDiagnostic(diagnostics, {
          code: 'module_rule_invalid',
          message: `Relationship kind "${relationship.kind}" does not allow target kind "${relationship.target.kind}"`,
          rootDir: identity.rootDir,
          moduleId: identity.moduleId,
          moduleVersion: identity.moduleVersion,
          file: ruleDocument.relativePath,
          path: `relationships[${relationshipIndex}].target.kind`,
          related: [
            {
              rootDir: identity.rootDir,
              moduleId: identity.moduleId,
              moduleVersion: identity.moduleVersion,
              file: compendium.definitionsFile,
              message: 'Relationship kind targetKinds are declared here'
            }
          ]
        });
      }

      const qualifierDefinitions = new Map(
        relationshipDefinition?.qualifierKeys.map((qualifier) => [
          qualifier.key,
          qualifier
        ]) ?? []
      );

      relationship.qualifiers.forEach((qualifier, qualifierIndex) => {
        const qualifierDefinition = qualifierDefinitions.get(qualifier.key);

        if (!qualifierDefinition) {
          addDiagnostic(diagnostics, {
            code: 'module_rule_invalid',
            message: `Relationship kind "${relationship.kind}" uses undeclared qualifier key "${qualifier.key}"`,
            rootDir: identity.rootDir,
            moduleId: identity.moduleId,
            moduleVersion: identity.moduleVersion,
            file: ruleDocument.relativePath,
            path: `relationships[${relationshipIndex}].qualifiers[${qualifierIndex}].key`,
            related: [
              {
                rootDir: identity.rootDir,
                moduleId: identity.moduleId,
                moduleVersion: identity.moduleVersion,
                file: compendium.definitionsFile,
                message: 'Declared qualifier keys are defined on relationship kinds here'
              }
            ]
          });
          return;
        }

        if (qualifierDefinition.type === qualifier.type) {
          return;
        }

        addDiagnostic(diagnostics, {
          code: 'module_rule_invalid',
          message: `Relationship qualifier "${qualifier.key}" expected type "${qualifierDefinition.type}" but received "${qualifier.type}"`,
          rootDir: identity.rootDir,
          moduleId: identity.moduleId,
          moduleVersion: identity.moduleVersion,
          file: ruleDocument.relativePath,
          path: `relationships[${relationshipIndex}].qualifiers[${qualifierIndex}].type`,
          related: [
            {
              rootDir: identity.rootDir,
              moduleId: identity.moduleId,
              moduleVersion: identity.moduleVersion,
              file: compendium.definitionsFile,
              message: 'Qualifier key types are declared here'
            }
          ]
        });
      });

      if (relationship.target.kind === 'rules_section') {
        if (!ruleIds.has(relationship.target.id)) {
          addDiagnostic(diagnostics, {
            code: 'module_rule_invalid',
            message: `Rule "${rule.id}" references unknown rules section target "${relationship.target.id}"`,
            rootDir: identity.rootDir,
            moduleId: identity.moduleId,
            moduleVersion: identity.moduleVersion,
            file: ruleDocument.relativePath,
            path: `relationships[${relationshipIndex}].target`
          });
        }

        return;
      }

      if (!declaredKinds.has(relationship.target.kind)) {
        addDiagnostic(diagnostics, {
          code: 'module_rule_invalid',
          message: `Rule "${rule.id}" references undeclared target kind "${relationship.target.kind}"`,
          rootDir: identity.rootDir,
          moduleId: identity.moduleId,
          moduleVersion: identity.moduleVersion,
          file: ruleDocument.relativePath,
          path: `relationships[${relationshipIndex}].target.kind`,
          related: [
            {
              rootDir: identity.rootDir,
              moduleId: identity.moduleId,
              moduleVersion: identity.moduleVersion,
              file: compendium.definitionsFile,
              message: 'Declared compendium kinds are defined here'
            }
          ]
        });
        return;
      }

      const targetRef = `${relationship.target.kind}:${relationship.target.id}`;

      if (knownRefs.has(targetRef)) {
        return;
      }

      addDiagnostic(diagnostics, {
        code: 'module_rule_invalid',
        message: `Rule "${rule.id}" references unknown compendium target "${targetRef}"`,
        rootDir: identity.rootDir,
        moduleId: identity.moduleId,
        moduleVersion: identity.moduleVersion,
        file: ruleDocument.relativePath,
        path: `relationships[${relationshipIndex}].target`,
        related: [
          {
            rootDir: identity.rootDir,
            moduleId: identity.moduleId,
            moduleVersion: identity.moduleVersion,
            file: compendium.recipeFile,
            message: 'Rules relationships must resolve inside this module pack'
          }
        ]
      });
    });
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
  compendium?: {
    bundle: LoadedCompendiumValidationBundle;
    definitionsFile: string;
    sourcesFile: string;
    recipeFile: string;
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
    compendium,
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

  validateLoadedRuleIntegrity({
    identity,
    rules,
    compendium,
    diagnostics
  });

  if (compendium) {
    validateLoadedCompendiumIntegrity({
      identity,
      compendium: compendium.bundle,
      ruleIds: new Set(rules.map((ruleDocument) => ruleDocument.rule.id)),
      definitionsFile: compendium.definitionsFile,
      sourcesFile: compendium.sourcesFile,
      recipeFile: compendium.recipeFile,
      diagnostics
    });
  }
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

  const advancementDerivedActorStateConfigPath = manifest.capabilities?.advancementDerivedActorState
    ? resolveReadableModulePath(
        identity,
        manifest.capabilities.advancementDerivedActorState.config,
        'file',
        'capabilities.advancementDerivedActorState.config',
        diagnostics
      )
    : null;

  const advancementDerivedActorState =
    advancementDerivedActorStateConfigPath &&
    manifest.capabilities?.advancementDerivedActorState
      ? (() => {
          const provider = manifest.capabilities.advancementDerivedActorState.provider;
          const providerKnown = hasAdvancementDerivedStateProvider(provider);

          if (!providerKnown) {
            addDiagnostic(diagnostics, {
              code: 'module_advancement_derived_actor_state_provider_invalid',
              message: `Unknown advancement-derived-state provider: ${provider}`,
              rootDir,
              moduleId: manifest.id,
              moduleVersion: manifest.version,
              file: 'module.yaml',
              path: 'capabilities.advancementDerivedActorState.provider'
            });
          }

          try {
            const config = loadAdvancementDerivedActorStateConfig(
              advancementDerivedActorStateConfigPath
            );

            if (!providerKnown) {
              return null;
            }

            return {
              provider,
              configPath: advancementDerivedActorStateConfigPath,
              config
            };
          } catch (error) {
            addDiagnostic(diagnostics, {
              code: 'module_advancement_derived_actor_state_invalid',
              message: `Invalid advancement-derived-state config at ${advancementDerivedActorStateConfigPath}: ${toMessage(error)}`,
              rootDir,
              moduleId: manifest.id,
              moduleVersion: manifest.version,
              file: manifest.capabilities.advancementDerivedActorState.config
            });
            return null;
          }
        })()
      : undefined;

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

  const compendium = manifest.compendium
    ? (() => {
        const definitionsPath = resolveReadableModulePath(
          identity,
          manifest.compendium.definitions,
          'file',
          'compendium.definitions',
          diagnostics,
          'module_compendium_invalid'
        );
        const sourcesPath = resolveReadableModulePath(
          identity,
          manifest.compendium.sources,
          'file',
          'compendium.sources',
          diagnostics,
          'module_compendium_invalid'
        );
        const recordPaths = manifest.compendium.records
          .map((recordPath, index) => ({
            relativePath: recordPath,
            path: resolveReadableModulePath(
              identity,
              recordPath,
              'file',
              `compendium.records[${index}]`,
              diagnostics,
              'module_compendium_invalid'
            )
          }))
          .filter(
            (recordFile): recordFile is { relativePath: string; path: string } =>
              recordFile.path !== null
          );
        const recipePath = resolveReadableModulePath(
          identity,
          manifest.compendium.recipes,
          'file',
          'compendium.recipes',
          diagnostics,
          'module_compendium_invalid'
        );

        if (
          !definitionsPath ||
          !sourcesPath ||
          recordPaths.length !== manifest.compendium.records.length ||
          !recipePath
        ) {
          return null;
        }

        try {
          return {
            definitionsPath,
            sourcesPath,
            recordPaths: recordPaths.map((recordFile) => recordFile.path),
            recipePath,
            ...(() => {
              const loaded = loadCompendiumBundle({
                rootDir: identity.rootDir,
                definitionsPath,
                sourcesPath,
                recordFiles: recordPaths,
                recipesPath: recipePath
              });

              return loaded;
            })()
          };
        } catch (error) {
          addDiagnostic(diagnostics, {
            code: 'module_compendium_invalid',
            message: `Invalid compendium bundle: ${toMessage(error)}`,
            rootDir,
            moduleId: manifest.id,
            moduleVersion: manifest.version,
            file: 'module.yaml',
            path: 'compendium',
            related: [
              {
                rootDir,
                moduleId: manifest.id,
                moduleVersion: manifest.version,
                file: manifest.compendium.definitions,
                message: 'Compendium definitions are declared here'
              },
              {
                rootDir,
                moduleId: manifest.id,
                moduleVersion: manifest.version,
                file: manifest.compendium.sources,
                message: 'Compendium sources are declared here'
              },
              ...manifest.compendium.records.map((recordFile) => ({
                rootDir,
                moduleId: manifest.id,
                moduleVersion: manifest.version,
                file: recordFile,
                message: 'Compendium records are declared here'
              })),
              {
                rootDir,
                moduleId: manifest.id,
                moduleVersion: manifest.version,
                file: manifest.compendium.recipes,
                message: 'Compendium recipes are declared here'
              }
            ]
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
    compendium: compendium
      ? {
          bundle: compendium,
          definitionsFile:
            manifest.compendium?.definitions ?? 'compendium/definitions.yaml',
          sourcesFile: manifest.compendium?.sources ?? 'compendium/sources.yaml',
          recipeFile: manifest.compendium?.recipes ?? 'compendium/recipes.yaml'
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
        mappings: manifest.character.mappings,
        runtimeCollections: manifest.character.runtimeCollections
      },
      templates,
      advancementDerivedActorState: advancementDerivedActorState ?? undefined,
      resources: stateDefinitions.resources,
      effects: stateDefinitions.effects,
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
            records: compendium.records,
            recipes: compendium.recipes
          }
        : undefined,
      rules: rules.map((entry) => entry.rule)
    }
  };
}
type RawModuleManifest = z.infer<typeof rawModuleManifestSchema>;
