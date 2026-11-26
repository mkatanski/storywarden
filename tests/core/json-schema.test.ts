import { describe, expect, it } from 'vitest';
import { compileJsonSchema, formatJsonSchemaErrors } from '../../src/core/json-schema.js';

describe('compileJsonSchema', () => {
  it('compiles a schema with an $id twice in the same process', () => {
    const schema = {
      $id: 'https://example.test/character.schema.json',
      type: 'object',
      required: ['name'],
      properties: { name: { type: 'string' } }
    };

    const first = compileJsonSchema(schema);
    const second = compileJsonSchema(structuredClone(schema));

    expect(first({ name: 'Nim' })).toBe(true);
    expect(second({ name: 'Nim' })).toBe(true);
    expect(second({})).toBe(false);
  });

  it('keeps two different schemas that share an $id apart', () => {
    const strings = compileJsonSchema({ $id: 'shared-id', type: 'string' });
    const numbers = compileJsonSchema({ $id: 'shared-id', type: 'number' });

    expect(strings('text')).toBe(true);
    expect(strings(1)).toBe(false);
    expect(numbers(1)).toBe(true);
    expect(numbers('text')).toBe(false);
  });

  it('resolves references to subschemas identified by $id inside one document', () => {
    const validate = compileJsonSchema({
      $id: 'https://example.test/root.schema.json',
      type: 'object',
      properties: { item: { $ref: 'item' } },
      $defs: { item: { $id: 'item', type: 'string' } }
    });

    expect(validate({ item: 'torch' })).toBe(true);
    expect(validate({ item: 3 })).toBe(false);
  });

  it('reuses the compiled validator for a schema with the same content', () => {
    const schema = { type: 'object', properties: { level: { type: 'integer' } } };

    expect(compileJsonSchema(structuredClone(schema))).toBe(compileJsonSchema(schema));
  });

  it('rejects documents that are not a JSON Schema', () => {
    expect(() => compileJsonSchema(null)).toThrow('schema must be object or boolean');
    expect(() => compileJsonSchema('object')).toThrow('schema must be object or boolean');
    expect(() => compileJsonSchema({ type: 'object', unknownKeyword: true })).toThrow(
      'strict mode: unknown keyword: "unknownKeyword"'
    );
    expect(() => compileJsonSchema([])).toThrow(/schema is invalid/);
  });
});

describe('formatJsonSchemaErrors', () => {
  it('joins instance paths and messages, using / for the document root', () => {
    const validate = compileJsonSchema({
      type: 'object',
      required: ['name'],
      properties: { name: { type: 'string' }, level: { type: 'integer' } }
    });

    expect(validate({ level: 'one' })).toBe(false);
    expect(formatJsonSchemaErrors(validate.errors)).toBe(
      "/ must have required property 'name'; /level must be integer"
    );
  });

  it('falls back to the given message when Ajv reports no errors', () => {
    expect(formatJsonSchemaErrors(null)).toBe('invalid');
    expect(formatJsonSchemaErrors([], 'validation failed')).toBe('validation failed');
  });
});
