// Public API of @storywarden/core/filesystem: paths contained in a root folder.
export {
  assertLexicallyContained,
  isPathInside,
  PathEscapeError,
  PathKindError,
  resolveContainedReadablePath,
  resolveContainedRealPath
} from './contained-path';
export { assertSafePathSegment } from './path-segment';
