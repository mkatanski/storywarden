import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { z } from 'zod';
import {
  compendiumDefinitionsDocumentSchema,
  compendiumRecordsDocumentSchema,
  playBundleRecipeDocumentSchema,
  sourceCatalogDocumentSchema
} from './types.js';
import { toErrorMessage } from '../core/error-message.js';
import {
  compileJsonSchema,
  formatJsonSchemaErrors,
  type JsonSchemaValidator
} from '../core/json-schema.js';

export type LoadedCompendiumRecordEntry = {
  record: z.infer<typeof compendiumRecordsDocumentSchema>['records'][number];
  sourceFile: string;
  recordIndex: number;
};

function resolveContainedReadablePath(input: {
  rootDir: string;
  baseDir: string;
  relativeOrAbsolutePath: string;
  description: string;
}) {
  const rootRealPath = fs.realpathSync(input.rootDir);
  const absolutePath = path.isAbsolute(input.relativeOrAbsolutePath)
    ? input.relativeOrAbsolutePath
    : path.resolve(input.baseDir, input.relativeOrAbsolutePath);
  const relativeToRoot = path.relative(rootRealPath, absolutePath);

  if (relativeToRoot.startsWith('..') || path.isAbsolute(relativeToRoot)) {
    throw new Error(`${input.description} escapes module root: ${input.relativeOrAbsolutePath}`);
  }

  let resolvedPath: string;

  try {
    resolvedPath = fs.realpathSync(absolutePath);
  } catch {
    throw new Error(
      `Expected ${input.description} to resolve to a readable file: ${input.relativeOrAbsolutePath}`
    );
  }

  const resolvedRelativeToRoot = path.relative(rootRealPath, resolvedPath);

  if (resolvedRelativeToRoot.startsWith('..') || path.isAbsolute(resolvedRelativeToRoot)) {
    throw new Error(`${input.description} escapes module root: ${input.relativeOrAbsolutePath}`);
  }

  const stats = fs.statSync(resolvedPath);

  if (!stats.isFile()) {
    throw new Error(
      `Expected ${input.description} to resolve to a readable file: ${input.relativeOrAbsolutePath}`
    );
  }

  fs.accessSync(resolvedPath, fs.constants.R_OK);

  return resolvedPath;
}

export function parseYamlFile(pathname: string): unknown {
  return YAML.parse(fs.readFileSync(pathname, 'utf8'));
}

function compileKindDataSchema(kindId: string, schemaPath: string): JsonSchemaValidator {
  try {
    return compileJsonSchema(parseYamlFile(schemaPath));
  } catch (error) {
    throw new Error(
      `Invalid compendium data schema for kind "${kindId}" at ${schemaPath}: ${toErrorMessage(error)}`,
      { cause: error }
    );
  }
}

export function loadCompendiumBundle(input: {
  rootDir: string;
  definitionsPath: string;
  sourcesPath: string;
  recordFiles: Array<{
    path: string;
    relativePath: string;
  }>;
  recipesPath: string;
}) {
  const definitions = compendiumDefinitionsDocumentSchema.parse(
    parseYamlFile(input.definitionsPath)
  );
  const sources = sourceCatalogDocumentSchema.parse(parseYamlFile(input.sourcesPath));
  const recordEntries = input.recordFiles.flatMap((recordFile) =>
    compendiumRecordsDocumentSchema
      .parse(parseYamlFile(recordFile.path))
      .records.map((record, recordIndex) => ({
        record,
        sourceFile: recordFile.relativePath,
        recordIndex
      }))
  );
  const records = recordEntries.map((entry) => entry.record);
  const recipes = playBundleRecipeDocumentSchema.parse(parseYamlFile(input.recipesPath)).recipes;

  for (const kind of definitions.kinds) {
    const schemaPath = resolveContainedReadablePath({
      rootDir: input.rootDir,
      baseDir: path.dirname(input.definitionsPath),
      relativeOrAbsolutePath: kind.dataSchema,
      description: `compendium data schema for kind "${kind.id}"`
    });
    const validate = compileKindDataSchema(kind.id, schemaPath);

    for (const record of records.filter((entry) => entry.kind === kind.id)) {
      if (validate(record.data)) {
        continue;
      }

      throw new Error(
        `Compendium record ${record.kind}:${record.id} failed data schema validation: ${formatJsonSchemaErrors(validate.errors, 'validation failed')}`
      );
    }
  }

  return {
    definitions,
    sources,
    records,
    recipes,
    recordEntries
  };
}
