import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { localeSchema } from '@storywarden/shared/domain';
import { assertSafePathSegment, SAFE_PATH_SEGMENT_PATTERN } from './path-segment';

/** Whether `value` passes `assertSafePathSegment`. */
function isSafePathSegment(value: string) {
  try {
    assertSafePathSegment(value, 'value');
    return true;
  } catch {
    return false;
  }
}

describe('assertSafePathSegment', () => {
  it('returns a single safe path segment', () => {
    expect(assertSafePathSegment('campaign-1', 'campaignId')).toBe('campaign-1');
  });

  it.each(['', '.', '..', '../x', 'a/b', 'a\\b', '/abs', '.hidden', '-flag', 'a b'])(
    'refuses %j, naming the value it checks',
    (value) => {
      expect(() => assertSafePathSegment(value, 'locale')).toThrow(
        'locale must be a single safe path segment'
      );
    }
  );
});

describe('the shared locale rule', () => {
  it('has the shape of a safe path segment, at least two characters long', () => {
    expect(z.toJSONSchema(localeSchema)).toMatchObject({
      pattern: SAFE_PATH_SEGMENT_PATTERN.source,
      minLength: 2
    });
  });

  it.each([
    'en',
    'pt-BR',
    'zh_Hant',
    'en.US',
    '42',
    'e',
    '',
    '..',
    '../x',
    'en/x',
    'en\\x',
    '/en',
    '.en',
    '-en',
    'en US',
    'español'
  ])('takes %j exactly when prompt loading would take it as a locale', (value) => {
    expect(localeSchema.safeParse(value).success).toBe(
      isSafePathSegment(value) && value.length >= 2
    );
  });
});
