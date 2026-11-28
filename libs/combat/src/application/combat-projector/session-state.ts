import type { CadenceStateRepository } from '../../infrastructure/persistence/sqlite-combat-state.repository';

export type SessionCadenceStatePatch = Partial<{
  activeEncounterId: string | null;
  activeTravelStateId: string | null;
  activeRestStateId: string | null;
  lastProgressionSequence: number;
}>;

export function upsertSession(
  state: CadenceStateRepository,
  sessionId: string,
  patch: SessionCadenceStatePatch
) {
  const current = state.getSession(sessionId) ?? {
    sessionId,
    activeEncounterId: null,
    activeTravelStateId: null,
    activeRestStateId: null,
    lastProgressionSequence: 0
  };

  state.upsertSession({
    ...current,
    ...patch
  });
}
