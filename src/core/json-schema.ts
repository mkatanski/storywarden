import { Ajv, type AnySchema, type ErrorObject, type ValidateFunction } from 'ajv';

export type JsonSchemaValidator = ValidateFunction;

/**
 * One Ajv instance for every JSON Schema the platform compiles: character sheets, compendium
 * record data, and narrative detail schemas.
 *
 * `addUsedSchema: false` keeps `compile` from registering a schema under its `$id`. A shared
 * instance would otherwise throw "schema with key or id ... already exists" the second time a
 * schema with an `$id` is compiled, and two modules could not both use the same `$id`.
 */
const ajv = new Ajv({ allErrors: true, strict: true, addUsedSchema: false });

/** Compiled validators keyed by schema text, so a schema read again from disk compiles once. */
const validatorsBySchemaText = new Map<string, JsonSchemaValidator>();

// Ajv checks the document against the JSON Schema meta-schema when it compiles it; this only
// rules out values that cannot be a schema at all.
function isSchemaCandidate(value: unknown): value is AnySchema {
  return typeof value === 'boolean' || (typeof value === 'object' && value !== null);
}

/**
 * Compiles a JSON Schema document. Throws when the document is not a valid schema in Ajv's
 * strict mode.
 */
export function compileJsonSchema(schema: unknown): JsonSchemaValidator {
  if (!isSchemaCandidate(schema)) {
    throw new Error('schema must be object or boolean');
  }

  const schemaText = JSON.stringify(schema);
  const cached = validatorsBySchemaText.get(schemaText);

  if (cached) {
    return cached;
  }

  const validate = ajv.compile(schema);
  validatorsBySchemaText.set(schemaText, validate);
  return validate;
}

/** Formats Ajv errors as `<instance path> <message>` pairs joined with `; `. */
export function formatJsonSchemaErrors(
  errors: readonly ErrorObject[] | null | undefined,
  fallbackMessage = 'invalid'
): string {
  if (!errors || errors.length === 0) {
    return fallbackMessage;
  }

  return errors
    .map((error) => `${error.instancePath || '/'} ${error.message ?? fallbackMessage}`)
    .join('; ');
}
