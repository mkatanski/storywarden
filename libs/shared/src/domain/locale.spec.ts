import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { localeSchema } from './locale';

const LOCALE_RULE =
  'a locale such as en or pt-BR, of at least 2 letters, digits, dots, underscores and hyphens, ' +
  'starting with a letter or a digit';

describe('localeSchema', () => {
  it.each(['en', 'pl', 'pt-BR', 'zh_Hant', 'en.US', '42', 'x-pirate'])('takes %s', (locale) => {
    expect(localeSchema.parse(locale)).toBe(locale);
  });

  it.each([
    ['one character', 'e'],
    ['an empty text', ''],
    ['a parent folder', '..'],
    ['a path through a parent folder', '../x'],
    ['a path of two segments', 'en/x'],
    ['a Windows path', 'en\\x'],
    ['an absolute path', '/en'],
    ['a leading dot', '.en'],
    ['a leading hyphen', '-en'],
    ['a space', 'en US'],
    ['a letter outside ASCII', 'español']
  ])('refuses %s, saying what a locale may hold', (_case, locale) => {
    const parsed = localeSchema.safeParse(locale);

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((issue) => issue.message)).toEqual([`must be ${LOCALE_RULE}`]);
  });

  it('describes the rule in its JSON schema, as a tool schema shows it', () => {
    expect(z.toJSONSchema(localeSchema)).toMatchObject({
      type: 'string',
      minLength: 2,
      pattern: '^[A-Za-z0-9][A-Za-z0-9._-]*$',
      description: LOCALE_RULE
    });
  });
});
