import fs from 'node:fs';
import path from 'node:path';
import { toErrorMessage } from '../../core/error-message.js';
import { resolveContainedReadablePath } from '../../filesystem/contained-path.js';
import type { ModuleDiagnosticsSink } from '../diagnostics.js';

type PathKind = 'file' | 'directory';

function normalizePathError(
  error: unknown,
  relativePath: string,
  description: string,
  kind: PathKind
) {
  const message = toErrorMessage(error);

  if (
    message.includes('escapes module root') ||
    message.startsWith('Expected ') ||
    message.includes(relativePath)
  ) {
    return message;
  }

  return `Expected ${description} to resolve to a ${kind}: ${relativePath}`;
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
      escapeError: () =>
        new Error(
          `Resolved module path "${relativePath}" escapes module root "${identity.rootDir}"`
        ),
      kindError: () => new Error(`Expected ${description} to resolve to a ${kind}: ${relativePath}`)
    });
  } catch (error) {
    const message = normalizePathError(error, relativePath, description, kind);
    sink.fileError(
      failureCode ?? (kind === 'file' ? 'module_file_invalid' : 'module_directory_invalid'),
      message,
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
