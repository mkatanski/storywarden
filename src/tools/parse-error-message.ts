type ParseIssue = {
  readonly message: string;
  readonly path?: readonly PropertyKey[];
};

function isParseIssue(value: unknown): value is ParseIssue {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  if (!('message' in value) || typeof value.message !== 'string') {
    return false;
  }

  return !('path' in value) || value.path === undefined || Array.isArray(value.path);
}

function readIssues(error: object): readonly ParseIssue[] | undefined {
  if (!('issues' in error) || !Array.isArray(error.issues) || error.issues.length === 0) {
    return undefined;
  }

  const issues: unknown[] = error.issues;
  return issues.every(isParseIssue) ? issues : undefined;
}

/** `a.b[0].c`: array indexes in brackets, every other segment after a dot. */
function dotPath(path: readonly PropertyKey[]): string {
  return path.reduce<string>((accumulated, segment, index) => {
    if (index === 0) {
      return String(segment);
    }

    if (typeof segment === 'number') {
      return `${accumulated}[${String(segment)}]`;
    }

    return `${accumulated}.${String(segment)}`;
  }, '');
}

function formatIssue(issue: ParseIssue): string {
  if (issue.path === undefined || issue.path.length === 0) {
    return issue.message;
  }

  return `${issue.message} at ${dotPath(issue.path)}`;
}

/** JSON when the value can be encoded (not circular, no bigint), otherwise `String`. */
function jsonOrString(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/**
 * Formats a failed parse as text: one line per zod issue, `message` or `message at <dot path>`.
 * It produces the same text as `getParseErrorMessage` in the MCP SDK, so every caller of the
 * tool registry gets the same validation errors. Anything that is not a zod error falls back to
 * its `message`, then to JSON, then to `String`.
 */
export function formatParseError(error: unknown): string {
  if (typeof error !== 'object' || error === null) {
    return String(error);
  }

  const issues = readIssues(error);

  if (issues !== undefined) {
    return issues.map(formatIssue).join('\n');
  }

  if ('message' in error && typeof error.message === 'string') {
    return error.message;
  }

  return jsonOrString(error);
}
