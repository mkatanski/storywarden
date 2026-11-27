import fs from 'node:fs';
import YAML from 'yaml';
import { compileJsonSchema, formatJsonSchemaErrors } from '#shared/json-schema.js';
import type { RuntimeCharacter } from './types.js';

export function createCharacterSchemaValidator(schemaPath: string) {
  const validate = compileJsonSchema(YAML.parse(fs.readFileSync(schemaPath, 'utf8')));

  return {
    validate(sheet: unknown): RuntimeCharacter['moduleSheet'] {
      if (validate(sheet)) {
        return sheet as RuntimeCharacter['moduleSheet'];
      }

      throw new Error(
        `Character sheet validation failed: ${formatJsonSchemaErrors(validate.errors)}`
      );
    }
  };
}
