import path from 'node:path';

const SAFE_PATH_SEGMENT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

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
