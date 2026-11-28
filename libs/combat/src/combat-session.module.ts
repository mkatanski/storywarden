import type { ActorsCampaignModule } from '@storywarden/characters';
import type { AuditModule } from '@storywarden/audit';
import type { TransactionRunner } from '@storywarden/core/database';
import type { CadenceModule } from './combat.module';
import { emptyCadenceDefinitions } from './domain/combat-definitions';
import type { CadenceSystem } from './application/ports/combat-system-source.port';
import { CadenceProjector } from './application/combat-projector';
import { CadenceService, type CadenceServiceDeps } from './application/combat.service';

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
