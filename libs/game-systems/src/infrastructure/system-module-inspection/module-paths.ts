import fs from 'node:fs';
import path from 'node:path';
import { toErrorMessage } from '@storywarden/shared/util';
import {
  PathEscapeError,
  PathKindError,
  resolveContainedReadablePath
} from '@storywarden/core/filesystem';
import type { ModuleDiagnosticsSink } from '../../domain/module-diagnostics';

type PathKind = 'file' | 'directory';

/** Node error codes for a path, or a parent of it, that does not resolve. */
const UNRESOLVED_PATH_CODES: ReadonlySet<unknown> = new Set(['ENOENT', 'ENOTDIR', 'ELOOP']);

/** Node error codes for a path that resolves but may not be read. */
const UNREADABLE_PATH_CODES: ReadonlySet<unknown> = new Set(['EACCES', 'EPERM']);

function nodeErrorCode(error: unknown): unknown {
  return error instanceof Error && 'code' in error ? error.code : undefined;
}

/** Turns a failure to resolve a module path into the message of its diagnostic. */
function describePathError(
  error: unknown,
  relativePath: string,
  description: string,
  kind: PathKind
) {
  if (error instanceof PathEscapeError || error instanceof PathKindError) {
    return error.message;
  }

  const code = nodeErrorCode(error);
  const unresolved = `Expected ${description} to resolve to a ${kind}: ${relativePath}`;

  if (UNRESOLVED_PATH_CODES.has(code)) {
    return unresolved;
  }

  if (UNREADABLE_PATH_CODES.has(code)) {
    return `Expected ${description} to be readable: ${relativePath}`;
  }

  return `${unresolved} (${toErrorMessage(error)})`;
}

export function resolveReadableModulePath(
  sink: ModuleDiagnosticsSink,
  relativePath: string,
  kind: PathKind,
  description: string,
  failureCode?: string
) {
  const { identity } = sink;

  try {
    return resolveContainedReadablePath({
      rootDir: identity.rootDir,
      segments: [relativePath],
      kind,
      escapeMessage: `Resolved module path "${relativePath}" escapes module root "${identity.rootDir}"`,
      kindMessage: `Expected ${description} to resolve to a ${kind}: ${relativePath}`
    });
  } catch (error) {
    sink.fileError(
      failureCode ?? (kind === 'file' ? 'module_file_invalid' : 'module_directory_invalid'),
      describePathError(error, relativePath, description, kind),
      relativePath
    );
    return null;
  }
}

export function resolveOptionalReadableModulePath(
  sink: ModuleDiagnosticsSink,
  relativePath: string,
  kind: PathKind,
  description: string
) {
  try {
    const rootRealPath = fs.realpathSync(sink.identity.rootDir);
    const absolutePath = path.resolve(rootRealPath, relativePath);

    if (!fs.existsSync(absolutePath)) {
      return null;
    }

    return resolveReadableModulePath(sink, relativePath, kind, description);
  } catch {
    return null;
  }
}
