export type ModuleDiagnosticSeverity = 'error' | 'warning';

export type ModuleDiagnosticLocation = {
  rootDir?: string;
  moduleId?: string;
  moduleVersion?: string;
  file?: string;
  path?: string;
};

export type ModuleDiagnosticRelatedLocation = ModuleDiagnosticLocation & {
  message?: string;
};

export type ModuleDiagnostic = ModuleDiagnosticLocation & {
  severity: ModuleDiagnosticSeverity;
  code: string;
  message: string;
  related?: ModuleDiagnosticRelatedLocation[];
};

type ModuleDiagnosticGroup = {
  key: string;
  label: string;
  diagnostics: ModuleDiagnostic[];
};

export function hasModuleErrors(diagnostics: ModuleDiagnostic[]) {
  return diagnostics.some((diagnostic) => diagnostic.severity === 'error');
}

function formatModuleScope(location: ModuleDiagnosticLocation) {
  if (!location.moduleId) {
    return undefined;
  }

  return location.moduleVersion
    ? `${location.moduleId}@${location.moduleVersion}`
    : location.moduleId;
}

function normalizeLocation(location: ModuleDiagnosticLocation) {
  if (location.file) {
    return {
      ...location,
      file: location.file,
      path: location.path
    };
  }

  return {
    ...location,
    file: location.path,
    path: undefined
  };
}

function formatDiagnosticLocation(location: ModuleDiagnosticLocation) {
  const normalized = normalizeLocation(location);
  const moduleScope = formatModuleScope(location);

  if (normalized.file && normalized.path) {
    if (moduleScope) {
      return `${normalized.file}:${normalized.path} [${moduleScope}]`;
    }

    if (normalized.rootDir) {
      return `${normalized.file}:${normalized.path} [${normalized.rootDir}]`;
    }

    return `${normalized.file}:${normalized.path}`;
  }

  if (normalized.file) {
    if (moduleScope) {
      return `${normalized.file} [${moduleScope}]`;
    }

    if (normalized.rootDir) {
      return `${normalized.file} [${normalized.rootDir}]`;
    }

    return normalized.file;
  }

  if (moduleScope) {
    return moduleScope;
  }

  if (location.rootDir) {
    return location.rootDir;
  }

  return '(general)';
}

function formatDiagnosticGroupLabel(location: ModuleDiagnosticLocation) {
  const normalized = normalizeLocation(location);
  const moduleScope = formatModuleScope(location);

  if (normalized.file) {
    if (moduleScope) {
      return `${normalized.file} [${moduleScope}]`;
    }

    if (normalized.rootDir) {
      return `${normalized.file} [${normalized.rootDir}]`;
    }

    return normalized.file;
  }

  if (moduleScope) {
    return moduleScope;
  }

  if (normalized.rootDir) {
    return normalized.rootDir;
  }

  return '(general)';
}

function getDiagnosticGroupKey(location: ModuleDiagnosticLocation) {
  const normalized = normalizeLocation(location);

  return JSON.stringify({
    rootDir: normalized.rootDir ?? null,
    moduleId: normalized.moduleId ?? null,
    moduleVersion: normalized.moduleVersion ?? null,
    file: normalized.file ?? null
  });
}

function summarizeDiagnostics(diagnostics: ModuleDiagnostic[]) {
  const errorCount = diagnostics.filter((diagnostic) => diagnostic.severity === 'error').length;
  const warningCount = diagnostics.length - errorCount;
  const parts: string[] = [];

  if (errorCount > 0) {
    parts.push(`${errorCount} ${errorCount === 1 ? 'error' : 'errors'}`);
  }

  if (warningCount > 0) {
    parts.push(`${warningCount} ${warningCount === 1 ? 'warning' : 'warnings'}`);
  }

  return parts.length > 0 ? parts.join(', ') : '0 diagnostics';
}

function groupDiagnosticsByLocation(diagnostics: ModuleDiagnostic[]) {
  const groupsByKey = new Map<string, ModuleDiagnosticGroup>();
  const groups: ModuleDiagnosticGroup[] = [];

  for (const diagnostic of diagnostics) {
    const key = getDiagnosticGroupKey(diagnostic);
    let group = groupsByKey.get(key);

    if (!group) {
      group = {
        key,
        label: formatDiagnosticGroupLabel(diagnostic),
        diagnostics: []
      };
      groupsByKey.set(key, group);
      groups.push(group);
    }

    group.diagnostics.push(diagnostic);
  }

  return groups;
}

export function formatModuleDiagnostics(diagnostics: ModuleDiagnostic[]) {
  if (diagnostics.length === 0) {
    return '';
  }

  const groups = groupDiagnosticsByLocation(diagnostics);
  const lines = [summarizeDiagnostics(diagnostics)];

  for (const group of groups) {
    lines.push('');
    lines.push(group.label);

    for (const diagnostic of group.diagnostics) {
      lines.push(
        `  ${diagnostic.severity.toUpperCase()} ${diagnostic.code}: ${diagnostic.message}`
      );

      if (diagnostic.file && diagnostic.path) {
        lines.push(`    Path: ${diagnostic.path}`);
      }

      if (!diagnostic.related || diagnostic.related.length === 0) {
        continue;
      }

      lines.push('    Related:');

      for (const relatedLocation of diagnostic.related) {
        const suffix = relatedLocation.message ? `: ${relatedLocation.message}` : '';
        lines.push(`      - ${formatDiagnosticLocation(relatedLocation)}${suffix}`);
      }
    }
  }

  return lines.join('\n');
}

export function createModuleDiagnostic(
  diagnostic: Omit<ModuleDiagnostic, 'severity'> & {
    severity?: ModuleDiagnosticSeverity;
  }
): ModuleDiagnostic {
  return {
    severity: diagnostic.severity ?? 'error',
    code: diagnostic.code,
    message: diagnostic.message,
    rootDir: diagnostic.rootDir,
    moduleId: diagnostic.moduleId,
    moduleVersion: diagnostic.moduleVersion,
    file: diagnostic.file,
    path: diagnostic.path,
    related: diagnostic.related?.map((relatedLocation) => ({
      rootDir: relatedLocation.rootDir,
      moduleId: relatedLocation.moduleId,
      moduleVersion: relatedLocation.moduleVersion,
      file: relatedLocation.file,
      path: relatedLocation.path,
      message: relatedLocation.message
    }))
  };
}

export type ModuleDiagnosticIdentity = {
  rootDir: string;
  moduleId?: string;
  moduleVersion?: string;
};

export type ModuleScopedRelatedLocation = Pick<
  ModuleDiagnosticRelatedLocation,
  'file' | 'path' | 'message'
>;

export type ModuleScopedDiagnostic = {
  code: string;
  message: string;
  file?: string;
  path?: string;
  related?: ModuleScopedRelatedLocation[];
};

/**
 * Collects error diagnostics for one module. Every diagnostic and related location it records
 * carries the bound identity, so call sites pass only what differs. It appends to `diagnostics`,
 * which a caller may pass in to share one list between several sinks.
 */
export class ModuleDiagnosticsSink {
  constructor(
    readonly identity: ModuleDiagnosticIdentity,
    readonly diagnostics: ModuleDiagnostic[] = []
  ) {}

  error(diagnostic: ModuleScopedDiagnostic): void {
    const { identity } = this;

    this.diagnostics.push(
      createModuleDiagnostic({
        code: diagnostic.code,
        message: diagnostic.message,
        rootDir: identity.rootDir,
        moduleId: identity.moduleId,
        moduleVersion: identity.moduleVersion,
        file: diagnostic.file,
        path: diagnostic.path,
        related: diagnostic.related?.map((relatedLocation) => ({
          rootDir: identity.rootDir,
          moduleId: identity.moduleId,
          moduleVersion: identity.moduleVersion,
          file: relatedLocation.file,
          path: relatedLocation.path,
          message: relatedLocation.message
        }))
      })
    );
  }

  fileError(code: string, message: string, file: string): void {
    this.error({ code, message, file });
  }
}

/** Migration wrapper for SW-65: authoring and tests still call it. Removed with the other `createX` wrappers. */
export function createModuleDiagnosticsSink(
  identity: ModuleDiagnosticIdentity,
  diagnostics?: ModuleDiagnostic[]
): ModuleDiagnosticsSink {
  return new ModuleDiagnosticsSink(identity, diagnostics);
}
