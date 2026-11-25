import fs from 'node:fs';
import path from 'node:path';
import { Ajv, type AnySchema } from 'ajv';
import YAML from 'yaml';
import { z } from 'zod';
import {
  compendiumDefinitionsDocumentSchema,
  compendiumRecordsDocumentSchema,
  playBundleRecipeDocumentSchema,
  sourceCatalogDocumentSchema
} from './types.js';

const ajv = new Ajv({
  allErrors: true,
  strict: true
});
const compiledSchemaCache = new Map<string, ReturnType<typeof ajv.compile>>();

export type LoadedCompendiumRecordEntry = {
  record: z.infer<typeof compendiumRecordsDocumentSchema>['records'][number];
  sourceFile: string;
  recordIndex: number;
};

function toMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function formatAjvErrors(errors: ReturnType<typeof ajv.compile>['errors']) {
  if (!errors || errors.length === 0) {
    return 'validation failed';
  }

  return errors
    .map((error) => `${error.instancePath || '/'} ${error.message ?? 'validation failed'}`.trim())
    .join('; ');
}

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
    let validate = compiledSchemaCache.get(schemaPath);

    if (!validate) {
      try {
        // Ajv rejects documents that are not a JSON Schema; the catch below reports that.
        validate = ajv.compile(parseYamlFile(schemaPath) as AnySchema);
        compiledSchemaCache.set(schemaPath, validate);
      } catch (error) {
        throw new Error(
          `Invalid compendium data schema for kind "${kind.id}" at ${schemaPath}: ${toMessage(error)}`,
          { cause: error }
        );
      }
    }

    for (const record of records.filter((entry) => entry.kind === kind.id)) {
      if (validate(record.data)) {
        continue;
      }

      throw new Error(
        `Compendium record ${record.kind}:${record.id} failed data schema validation: ${formatAjvErrors(validate.errors)}`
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
