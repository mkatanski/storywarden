import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import {
  moduleManifestSchema,
  moduleRuleSchema,
  rawModuleManifestSchema
} from './types.js';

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

export function loadSystemModule(root: URL) {
  const rootDir = fileURLToPath(root);
  const manifestPath = path.join(rootDir, 'module.yaml');
  const rawManifest = rawModuleManifestSchema.parse(
    YAML.parse(fs.readFileSync(manifestPath, 'utf8'))
  );

  if (rawManifest.extensions.mode !== 'declarative') {
    throw new Error(`Unsupported module extension mode: ${rawManifest.extensions.mode}`);
  }

  const manifest = moduleManifestSchema.parse(rawManifest);
  assertReadableModulePath(
    rootDir,
    manifest.schema.character,
    'file',
    'schema.character'
  );
  assertReadableModulePath(
    rootDir,
    manifest.schema.resources,
    'file',
    'schema.resources'
  );
  assertReadableModulePath(
    rootDir,
    manifest.schema.effects,
    'file',
    'schema.effects'
  );
  const promptsRoot = assertReadableModulePath(
    rootDir,
    manifest.prompts.root,
    'directory',
    'prompts.root'
  );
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
    rules
  };
}
