import type { ScopeCoordinates, StoredRuntimeCharacter } from '#domains/actors/index.js';
import type { EventLog } from '#domains/audit/index.js';
import type { Visibility } from '#shared/visibility.js';

export type FakeEvent = {
  sessionId: string;
  kind: string;
  payload: unknown;
  visibility: Visibility | undefined;
  metadata: { turnId?: string; policyVersionId?: number } | undefined;
};

/** An event log that keeps its appends in `events`, so tests can read them back. */
export type FakeEventLog = Pick<EventLog, 'append'> & { readonly events: FakeEvent[] };

/** A fake event log; its `events` hold every append in order. */
export function createFakeEventLog(): FakeEventLog {
  const events: FakeEvent[] = [];

  return {
    events,
    append(sessionId, kind, payload, visibility, metadata) {
      events.push({ sessionId, kind, payload, visibility, metadata });
      return events.length;
    }
  };
}

/**
 * A fake method that throws until a test overrides it. `path` names it in the error, for example
 * `notStubbed('effectStateService.applyEffect')`.
 */
export function notStubbed(path: string): () => never {
  return () => {
    throw new Error(`fake tool deps: ${path} not stubbed`);
  };
}

/**
 * A stored character for fakes of `characters.get` and `characterScope.require`, which return what
 * `CharacterRepository.get` returns. Only the id and the scope coordinates vary; the sheets are
 * empty.
 */
export function fakeStoredCharacter(
  character: ScopeCoordinates & { id: string }
): StoredRuntimeCharacter {
  return {
    ...character,
    kind: 'player',
    sheetVersion: 1,
    sourceLibraryId: undefined,
    moduleSheetJson: '{}',
    derivedCacheJson: '{}',
    moduleSheet: {},
    derivedCache: {}
  };
}
