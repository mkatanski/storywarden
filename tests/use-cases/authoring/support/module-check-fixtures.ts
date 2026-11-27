import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function createBrokenModuleRoot() {
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-check-'));

  mkdirSync(path.join(rootDir, 'schema'), { recursive: true });
  mkdirSync(path.join(rootDir, 'prompts'), { recursive: true });

  writeFileSync(
    path.join(rootDir, 'module.yaml'),
    [
      'id: example-fantasy',
      'version: 0.2.0',
      'displayName: Example Fantasy',
      'engineVersion: 1',
      'defaultLocale: en',
      'supportedLocales:',
      '  - en',
      'schema:',
      '  character: schema/missing-character.yaml',
      '  resources: schema/resources.yaml',
      '  effects: schema/effects.yaml',
      'character:',
      '  creation: creation/character.yaml',
      '  mappings:',
      '    displayName: /identity/name',
      'rules: []',
      'prompts:',
      '  root: prompts',
      'extensions:',
      '  mode: declarative'
    ].join('\n')
  );

  return rootDir;
}

export function createModuleRootWithExamples(exampleFiles: Record<string, string>) {
  const sourceRoot = fileURLToPath(
    new URL('../../../../systems/example-fantasy/0.2.0/', import.meta.url)
  );
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-check-examples-'));

  cpSync(sourceRoot, rootDir, { recursive: true });
  mkdirSync(path.join(rootDir, 'examples'), { recursive: true });

  for (const [fileName, contents] of Object.entries(exampleFiles)) {
    writeFileSync(path.join(rootDir, 'examples', fileName), contents, 'utf8');
  }

  return rootDir;
}
