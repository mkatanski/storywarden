import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Ajv } from 'ajv';
import YAML from 'yaml';
import { loadCadenceDefinitions } from '../cadence/definition-loader.js';
import { loadCharacterStateDefinitions } from '../character-state/definition-loader.js';
import { loadResolutionProfiles } from '../resolution/profile-loader.js';
import {
  moduleManifestSchema,
  moduleRuleSchema,
  type LoadedSystemModule,
  rawModuleManifestSchema
} from './types.js';

const ajv = new Ajv({ allErrors: true, strict: true });

const characterCreationSchema = {
  type: 'object',
  required: ['type', 'steps'],
  additionalProperties: true,
  properties: {
    type: {
      const: 'prompt_assisted'
    },
    steps: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'prompt', 'target'],
        additionalProperties: true,
        properties: {
          id: { type: 'string', minLength: 1 },
          prompt: { type: 'string', minLength: 1 },
          target: { type: 'string', minLength: 1 }
        }
      }
    }
  }
} as const;

const validateCharacterCreation = ajv.compile(characterCreationSchema);

function resolveModulePath(rootDir: string, relativePath: string) {
  const rootRealPath = fs.realpathSync(rootDir);
  const absolutePath = path.resolve(rootRealPath, relativePath);
  const relativeToLexicalRoot = path.relative(rootRealPath, absolutePath);

  if (
    relativeToLexicalRoot.startsWith('..') ||
    path.isAbsolute(relativeToLexicalRoot)
  ) {
    throw new Error(
      `Resolved module path "${relativePath}" escapes module root "${rootDir}"`
    );
  }

  const resolvedPath = fs.realpathSync(absolutePath);
  const relativeToRoot = path.relative(rootRealPath, resolvedPath);

  if (relativeToRoot.startsWith('..') || path.isAbsolute(relativeToRoot)) {
    throw new Error(
      `Resolved module path "${relativePath}" escapes module root "${rootDir}"`
    );
  }

  return resolvedPath;
}

function assertReadableModulePath(
  rootDir: string,
  relativePath: string,
  kind: 'file' | 'directory',
  description: string
) {
  const resolvedPath = resolveModulePath(rootDir, relativePath);
  const stats = fs.statSync(resolvedPath);

  if (kind === 'file' && !stats.isFile()) {
    throw new Error(
      `Expected ${description} to resolve to a file: ${relativePath}`
    );
  }

  if (kind === 'directory' && !stats.isDirectory()) {
    throw new Error(
      `Expected ${description} to resolve to a directory: ${relativePath}`
    );
  }

  fs.accessSync(resolvedPath, fs.constants.R_OK);

  return resolvedPath;
}

function parseYamlDocument(pathname: string) {
  return YAML.parse(fs.readFileSync(pathname, 'utf8'));
}

function validateCharacterSchemaDocument(characterSchemaPath: string) {
  const schemaDocument = parseYamlDocument(characterSchemaPath);

  try {
    ajv.compile(schemaDocument);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Invalid schema.character JSON Schema at ${characterSchemaPath}: ${message}`
    );
  }
}

function validateCharacterCreationDocument(characterCreationPath: string) {
  const creationDocument = parseYamlDocument(characterCreationPath);

  if (!validateCharacterCreation(creationDocument)) {
    throw new Error(
      `Invalid character.creation document at ${characterCreationPath}: ${ajv.errorsText(validateCharacterCreation.errors)}`
    );
  }
}

export function loadSystemModule(root: URL): LoadedSystemModule {
  const rootDir = fileURLToPath(root);
  const manifestPath = path.join(rootDir, 'module.yaml');
  const rawManifest = rawModuleManifestSchema.parse(
    YAML.parse(fs.readFileSync(manifestPath, 'utf8'))
  );

  if (rawManifest.extensions.mode !== 'declarative') {
    throw new Error(`Unsupported module extension mode: ${rawManifest.extensions.mode}`);
  }

  const manifest = moduleManifestSchema.parse(rawManifest);
  const characterSchemaPath = assertReadableModulePath(
    rootDir,
    manifest.schema.character,
    'file',
    'schema.character'
  );
  validateCharacterSchemaDocument(characterSchemaPath);
  const characterCreationPath = assertReadableModulePath(
    rootDir,
    manifest.character.creation,
    'file',
    'character.creation'
  );
  validateCharacterCreationDocument(characterCreationPath);
  const resourcesPath = assertReadableModulePath(
    rootDir,
    manifest.schema.resources,
    'file',
    'schema.resources'
  );
  const effectsPath = assertReadableModulePath(
    rootDir,
    manifest.schema.effects,
    'file',
    'schema.effects'
  );
  const stateDefinitions = loadCharacterStateDefinitions({
    resourcesPath,
    effectsPath
  });
  const promptsRoot = assertReadableModulePath(
    rootDir,
    manifest.prompts.root,
    'directory',
    'prompts.root'
  );
  const resolutionProfilesPath = manifest.resolution
    ? assertReadableModulePath(
        rootDir,
        manifest.resolution.profiles,
        'file',
        'resolution.profiles'
      )
    : null;
  const cadenceDefinitionsPath = manifest.cadence
    ? assertReadableModulePath(
        rootDir,
        manifest.cadence.definitions,
        'file',
        'cadence.definitions'
      )
    : null;
  for (const [index, relativePath] of manifest.rules.entries()) {
    assertReadableModulePath(rootDir, relativePath, 'file', `rules[${index}]`);
  }

  const rules = manifest.rules.map((relativePath) => {
    const absolutePath = resolveModulePath(rootDir, relativePath);
    return moduleRuleSchema.parse(
      YAML.parse(fs.readFileSync(absolutePath, 'utf8'))
    );
  });

  return {
    ...manifest,
    rootDir,
    promptsRoot,
    character: {
      schemaPath: characterSchemaPath,
      creationPath: characterCreationPath,
      mappings: manifest.character.mappings
    },
    resources: stateDefinitions.resources,
    effects: stateDefinitions.effects,
    resolution: resolutionProfilesPath
      ? {
          profilesPath: resolutionProfilesPath,
          profiles: loadResolutionProfiles(resolutionProfilesPath)
        }
      : undefined,
    cadence: cadenceDefinitionsPath
      ? {
          definitionsPath: cadenceDefinitionsPath,
          definitions: loadCadenceDefinitions(cadenceDefinitionsPath)
        }
      : undefined,
    rules
  };
}
