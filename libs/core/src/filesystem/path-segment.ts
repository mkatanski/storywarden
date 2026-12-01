import path from 'node:path';
import { SAFE_PATH_SEGMENT_PATTERN } from '@storywarden/shared/util';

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
