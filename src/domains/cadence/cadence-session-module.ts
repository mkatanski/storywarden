import type { ActorsCampaignModule } from '#domains/actors/index.js';
import type { AuditModule } from '#domains/audit/index.js';
import type { TransactionRunner } from '#infra/db/database.js';
import type { CadenceModule } from './cadence-module.js';
import { emptyCadenceDefinitions } from './definitions.js';
import type { CadenceSystem } from './ports.js';
import { CadenceProjector } from './projector.js';
import { CadenceService, type CadenceServiceDeps } from './service.js';

/** The session the cadence session module is built for, and its campaign's pinned module. */
export type CadenceSessionScope = {
  sessionId: string;
  /** Read on every append, so events carry the turn metadata current at that moment. */
  getEventMetadata: CadenceServiceDeps['getEventMetadata'];
  transaction: TransactionRunner;
  system: CadenceSystem;
};

/** What the cadence session module receives: its scope and the modules it imports. */
export type CadenceSessionModuleDeps = {
  scope: CadenceSessionScope;
  cadence: CadenceModule;
  audit: AuditModule;
  actors: ActorsCampaignModule;
};

/**
 * The cadence domain at session scope: the session's cadence service over the pinned module's
 * cadence definitions, or empty definitions when the module has none.
 */
export class CadenceSessionModule {
  readonly cadenceService: CadenceService;

  constructor({ scope, cadence, audit, actors }: CadenceSessionModuleDeps) {
    const definitions = scope.system.cadence?.definitions ?? emptyCadenceDefinitions();

    this.cadenceService = new CadenceService({
      sessionId: scope.sessionId,
      progression: cadence.progression,
      cadenceState: cadence.cadenceState,
      projector: new CadenceProjector(cadence.cadenceState, definitions),
      cadenceDefinitions: definitions,
      eventLog: audit.eventLog,
      listCharacterIds: () => actors.characterScope.listSummaries().map((summary) => summary.id),
      effectService: actors.characterEffectExpiry,
      recoveryService: actors.recoveryService,
      getEventMetadata: scope.getEventMetadata,
      transaction: scope.transaction
    });
  }
}
