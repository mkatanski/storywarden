import type { AuditModule, EventMetadata } from '@storywarden/audit';
import type { ActorsModule } from './characters.module';
import { CharacterReconciliationRecorder } from './application/state/character-reconciliation-recorder';

/** The session the actors session module is built for. */
export type ActorsSessionScope = {
  sessionId: string;
  /** Read on every append, so events carry the turn metadata current at that moment. */
  getEventMetadata: () => EventMetadata | undefined;
};

/**
 * The actors domain at session scope: records character state reconciliations in the session's
 * event log.
 */
export class ActorsSessionModule {
  readonly reconciliationRecorder: CharacterReconciliationRecorder;

  constructor(scope: ActorsSessionScope, actors: ActorsModule, audit: AuditModule) {
    this.reconciliationRecorder = new CharacterReconciliationRecorder({
      sessionId: scope.sessionId,
      getEventMetadata: scope.getEventMetadata,
      eventLog: audit.eventLog,
      resources: actors.runtimeSubjectResources
    });
  }
}
