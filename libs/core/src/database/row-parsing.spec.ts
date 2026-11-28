import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { parseJsonColumn } from './row-parsing';

describe('parseJsonColumn', () => {
  const tagsSchema = z.array(z.string());
  const source = { column: 'tags_json', owner: 'note a' };

  it('returns the parsed value when it matches the schema', () => {
    expect(parseJsonColumn(tagsSchema, '["red","blue"]', source)).toEqual(['red', 'blue']);
  });

  it('names the column and its row when the JSON does not parse', () => {
    expect(() => parseJsonColumn(tagsSchema, '["red"', source)).toThrow(
      /^Invalid tags_json stored for note a: /
    );
  });

  it('names the column, its row and the mismatch when the value does not match the schema', () => {
    expect(() => parseJsonColumn(tagsSchema, '["red", 3]', source)).toThrow(
      /Invalid tags_json stored for note a:[\s\S]*expected string/
    );
  });
});
