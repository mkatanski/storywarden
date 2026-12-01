import path from 'node:path';

/**
 * A single path segment: letters, digits, `.`, `_` and `-`, starting with a letter or a digit.
 * The shared kernel's locale rule (`localeSchema`) has the same shape, which
 * `path-segment.spec.ts` pins.
 */
export const SAFE_PATH_SEGMENT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function assertSafePathSegment(value: string, label: string) {
  if (
    !SAFE_PATH_SEGMENT_PATTERN.test(value) ||
    value === '.' ||
    value === '..' ||
    path.isAbsolute(value) ||
    value.includes('/') ||
    value.includes('\\')
  ) {
    throw new Error(`${label} must be a single safe path segment`);
  }

  return value;
}
