import type { AuditModule } from '#domains/audit/index.js';
import type { TransactionRunner } from '#infra/db/database.js';
import { NarrativeInfluenceService } from './narrative-influence-service.js';
import type { NarrativeModule } from './narrative-module.js';

/** The session the narrative session module is built for, and the transaction runner. */
export type NarrativeSessionScope = {
  sessionId: string;
  transaction: TransactionRunner;
};

/**
 * The narrative domain at session scope: the session's narrative influences, recorded as
 * owner-audit explanations in the audit domain.
 */
export class NarrativeSessionModule {
  readonly narrativeInfluenceService: NarrativeInfluenceService;

  constructor(scope: NarrativeSessionScope, narrative: NarrativeModule, audit: AuditModule) {
    this.narrativeInfluenceService = new NarrativeInfluenceService({
      sessionId: scope.sessionId,
      transaction: scope.transaction,
      eventLog: audit.eventLog,
      explanations: audit.explanations,
      pending: narrative.pendingNarrativeInfluences
    });
  }
}
