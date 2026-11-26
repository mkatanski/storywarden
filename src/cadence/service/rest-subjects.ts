export function parseCharacterSubjects(value: unknown): Array<{ kind: 'character'; id: string }> {
  if (!Array.isArray(value)) {
    return [];
  }

  const subjects = new Map<string, { kind: 'character'; id: string }>();

  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      continue;
    }

    const subject = entry as Record<string, unknown>;
    const id = typeof subject.id === 'string' ? subject.id.trim() : '';

    if (subject.kind !== 'character' || id.length === 0) {
      continue;
    }

    subjects.set(id, {
      kind: 'character',
      id
    });
  }

  return [...subjects.values()];
}
