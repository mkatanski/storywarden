import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readYamlFile } from '#domains/actors/characters/files.js';
import { createCharacterSchemaValidator } from '#domains/actors/characters/schema-validator.js';
import { loadSystemModule } from '#domains/game-system/module-loader.js';
import { builtInAdvancementProviders } from '#use-cases/scopes/advancement-providers.js';

describe('createCharacterSchemaValidator', () => {
  it('accepts a valid module-owned sheet without runtime resources and rejects an invalid one', () => {
    const system = loadSystemModule(
      new URL('../../../../systems/example-fantasy/0.2.0/', import.meta.url),
      builtInAdvancementProviders
    );
    const validator = createCharacterSchemaValidator(system.character.schemaPath);

    expect(() =>
      validator.validate({
        identity: { name: 'Nim', archetype: 'Scout' },
        narrative: { origin: 'Road camp' },
        mechanics: { core: { focus: 'awareness' } }
      })
    ).not.toThrow();

    expect(() =>
      validator.validate({
        identity: { name: '' },
        narrative: {},
        mechanics: {},
        resources: {}
      })
    ).toThrowError(/character sheet validation failed/i);
  });

  it('ignores draft errors at, inside or above pending step targets and rejects the others', () => {
    const system = loadSystemModule(
      new URL('../../../../systems/example-fantasy/0.2.0/', import.meta.url),
      builtInAdvancementProviders
    );
    const validator = createCharacterSchemaValidator(system.character.schemaPath);
    const draft = {
      identity: { name: 'Unnamed', archetype: '' },
      narrative: { origin: '' },
      mechanics: { core: {} }
    };
    const missingFields = {
      identity: { name: 'Nim' },
      narrative: {},
      mechanics: { core: {} }
    };

    expect(validator.validateDraft(draft, ['/identity/archetype', '/narrative/origin'])).toBe(
      draft
    );
    expect(validator.validateDraft(missingFields, ['/identity', '/narrative/origin/text'])).toBe(
      missingFields
    );
    expect(() => validator.validateDraft(draft, ['/narrative/origin'])).toThrowError(
      /character sheet validation failed/i
    );
    expect(() => validator.validateDraft(missingFields, [])).toThrowError(
      /character sheet validation failed/i
    );
  });

  it('rejects non-object YAML documents when reading files', () => {
    const rootDir = mkdtempSync(path.join(os.tmpdir(), 'character-yaml-'));
    const scalarPath = path.join(rootDir, 'scalar.yaml');
    const arrayPath = path.join(rootDir, 'array.yaml');

    writeFileSync(scalarPath, 'hello', 'utf8');
    writeFileSync(arrayPath, '- hello', 'utf8');

    expect(() => readYamlFile(scalarPath)).toThrowError(/must contain an object document/i);
    expect(() => readYamlFile(arrayPath)).toThrowError(/must contain an object document/i);
  });
});
