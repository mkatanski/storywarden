import type { ModuleDiagnosticsSink } from '../diagnostics.js';
import type { ModuleManifest } from '../types.js';
import { resolveReadableModulePath } from './module-paths.js';

/** Resolves `prompts.root`, the directory prompt fragments load from. */
export function resolvePromptsRoot(manifest: ModuleManifest, sink: ModuleDiagnosticsSink) {
  return resolveReadableModulePath(sink, manifest.prompts.root, 'directory', 'prompts.root');
}

/** Resolves `templates.characters`, the directory of starter character templates. */
export function loadTemplatesSection(manifest: ModuleManifest, sink: ModuleDiagnosticsSink) {
  if (!manifest.templates) {
    return undefined;
  }

  const charactersRoot = resolveReadableModulePath(
    sink,
    manifest.templates.characters,
    'directory',
    'templates.characters'
  );

  return charactersRoot
    ? {
        charactersRoot
      }
    : undefined;
}
