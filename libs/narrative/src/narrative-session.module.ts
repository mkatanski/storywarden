import type { EventLogRepository, ExplanationRepository } from '@storywarden/audit';
import type { TransactionRunner } from '@storywarden/core/database';
import { NarrativeInfluenceService } from './application/narrative-influence.service';
import type { NarrativeModule } from './narrative.module';

/** The session the narrative session module is built for, and the transaction runner. */
export type NarrativeSessionScope = {
  sessionId: string;
  transaction: TransactionRunner;
};

/** What the narrative session module receives: its scope and what it imports. */
export type NarrativeSessionModuleDeps = {
  scope: NarrativeSessionScope;
  narrative: NarrativeModule;
  eventLog: EventLogRepository;
  explanations: ExplanationRepository;
};

/**
 * The narrative domain at session scope: the session's narrative influences, recorded as
 * owner-audit explanations in the audit domain.
 */
export class NarrativeSessionModule {
  readonly narrativeInfluenceService: NarrativeInfluenceService;

  constructor({ scope, narrative, eventLog, explanations }: NarrativeSessionModuleDeps) {
    this.narrativeInfluenceService = new NarrativeInfluenceService({
      sessionId: scope.sessionId,
      transaction: scope.transaction,
      eventLog,
      explanations,
      pending: narrative.pendingNarrativeInfluences
    });
  }
}
