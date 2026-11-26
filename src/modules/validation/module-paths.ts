import fs from 'node:fs';
import path from 'node:path';
import { toErrorMessage } from '../../core/error-message.js';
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
    const rootRealPath = fs.realpathSync(identity.rootDir);
    const absolutePath = path.resolve(rootRealPath, relativePath);
    const relativeToLexicalRoot = path.relative(rootRealPath, absolutePath);

    if (relativeToLexicalRoot.startsWith('..') || path.isAbsolute(relativeToLexicalRoot)) {
      throw new Error(
        `Resolved module path "${relativePath}" escapes module root "${identity.rootDir}"`
      );
    }

    const resolvedPath = fs.realpathSync(absolutePath);
    const relativeToRoot = path.relative(rootRealPath, resolvedPath);

    if (relativeToRoot.startsWith('..') || path.isAbsolute(relativeToRoot)) {
      throw new Error(
        `Resolved module path "${relativePath}" escapes module root "${identity.rootDir}"`
      );
    }

    const stats = fs.statSync(resolvedPath);

    if (kind === 'file' && !stats.isFile()) {
      throw new Error(`Expected ${description} to resolve to a file: ${relativePath}`);
    }

    if (kind === 'directory' && !stats.isDirectory()) {
      throw new Error(`Expected ${description} to resolve to a directory: ${relativePath}`);
    }

    fs.accessSync(resolvedPath, fs.constants.R_OK);

    return resolvedPath;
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
