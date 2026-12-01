/**
 * A single path segment: letters, digits, `.`, `_` and `-`, starting with a letter or a digit.
 * Core's `assertSafePathSegment` guards a path with it, and the shared kernel's locale rule
 * (`localeSchema`) reuses it, because a locale names a folder.
 */
export const SAFE_PATH_SEGMENT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
