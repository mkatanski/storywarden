import type { ExampleKnownIds } from './types.js';

/** What every example reference check needs: the module's known ids, the example's characters, and a sink. */
export type ExampleReferenceContext = {
  knownIds: ExampleKnownIds;
  characterIds: Set<string>;
  addReferenceIssue: (message: string, diagnosticPath?: string) => void;
};

export function assertKnownCharacterId(
  context: ExampleReferenceContext,
  characterId: unknown,
  message: string,
  diagnosticPath: string
) {
  if (typeof characterId === 'string' && !context.characterIds.has(characterId)) {
    context.addReferenceIssue(`${message} "${characterId}"`, diagnosticPath);
  }
}

export function assertKnownSubjectRef(
  context: ExampleReferenceContext,
  subject: unknown,
  message: string,
  diagnosticPath: string
) {
  if (!subject || typeof subject !== 'object' || Array.isArray(subject)) {
    context.addReferenceIssue(`${message} must be an object`, diagnosticPath);
    return;
  }

  const typedSubject = subject as Record<string, unknown>;

  if (typedSubject.kind !== 'character') {
    context.addReferenceIssue(`${message} must use a character subject`, diagnosticPath);
    return;
  }

  if (typeof typedSubject.id !== 'string' || !context.characterIds.has(typedSubject.id)) {
    context.addReferenceIssue(`${message} "${String(typedSubject.id)}"`, diagnosticPath);
  }
}
