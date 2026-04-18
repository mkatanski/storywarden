import fs from 'node:fs';
import { Ajv } from 'ajv';
import YAML from 'yaml';
import type { RuntimeCharacter } from './types.js';

function formatAjvErrors(errors: Array<{ instancePath?: string; message?: string }>) {
  return errors
    .map((error) => `${error.instancePath || '/'} ${error.message ?? 'invalid'}`)
    .join('; ');
}

function createValidator(schema: Record<string, unknown> | boolean) {
  const ajv = new Ajv({
    allErrors: true,
    strict: true
  });

  return ajv.compile(schema);
}

export function createCharacterSchemaValidator(schemaPath: string) {
  const schema = YAML.parse(fs.readFileSync(schemaPath, 'utf8')) as Record<string, unknown>;
  const validate = createValidator(schema);

  return {
    validate(sheet: unknown): RuntimeCharacter['moduleSheet'] {
      if (validate(sheet)) {
        return sheet as RuntimeCharacter['moduleSheet'];
      }

      throw new Error(
        `Character sheet validation failed: ${formatAjvErrors(validate.errors ?? [])}`
      );
    }
  };
}
