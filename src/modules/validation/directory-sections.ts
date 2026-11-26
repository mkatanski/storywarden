import type { ModuleDiagnosticsSink } from '../diagnostics.js';
import type { RawModuleManifest } from './manifest.js';
import { resolveReadableModulePath } from './module-paths.js';

/** Resolves `prompts.root`, the directory prompt fragments load from. */
export function resolvePromptsRoot(manifest: RawModuleManifest, sink: ModuleDiagnosticsSink) {
  return resolveReadableModulePath(sink, manifest.prompts.root, 'directory', 'prompts.root');
}

/** Resolves `templates.characters`, the directory of starter character templates. */
export function loadTemplatesSection(manifest: RawModuleManifest, sink: ModuleDiagnosticsSink) {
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
