import path from 'node:path';
import { z } from 'zod';
import { toErrorMessage } from '../../core/error-message.js';
import { createModuleDiagnosticsSink, type ModuleDiagnostic } from '../diagnostics.js';
import { moduleManifestSchema, type ModuleManifest } from '../types.js';
import { parseYamlDocument } from './yaml-documents.js';

function formatZodIssues(error: z.ZodError) {
  return error.issues
    .map((issue) => {
      const issuePath = issue.path.length > 0 ? issue.path.join('.') : '/';
      return `${issuePath}: ${issue.message}`;
    })
    .join('; ');
}

/**
 * Parses `module.yaml`. Returns `null` with a `module_manifest_invalid` diagnostic when it does
 * not match the schema, and reports the rules the schema leaves out as their own diagnostics.
 */
export function validateModuleManifest(
  rootDir: string,
  diagnostics: ModuleDiagnostic[]
): ModuleManifest | null {
  const manifestPath = path.join(rootDir, 'module.yaml');

  try {
    const manifest = moduleManifestSchema.parse(parseYamlDocument(manifestPath));
    const sink = createModuleDiagnosticsSink(
      { rootDir, moduleId: manifest.id, moduleVersion: manifest.version },
      diagnostics
    );

    if (manifest.extensions.mode !== 'declarative') {
      sink.error({
        code: 'module_extension_mode_unsupported',
        message: `Unsupported module extension mode: ${manifest.extensions.mode}`,
        file: 'module.yaml',
        path: 'extensions.mode'
      });
    }

    if (!manifest.supportedLocales.includes(manifest.defaultLocale)) {
      sink.error({
        code: 'module_default_locale_invalid',
        message: 'defaultLocale must be included in supportedLocales',
        file: 'module.yaml',
        path: 'defaultLocale'
      });
    }

    return manifest;
  } catch (error) {
    createModuleDiagnosticsSink({ rootDir }, diagnostics).fileError(
      'module_manifest_invalid',
      `Invalid module manifest at ${manifestPath}: ${error instanceof z.ZodError ? formatZodIssues(error) : toErrorMessage(error)}`,
      'module.yaml'
    );
    return null;
  }
}
