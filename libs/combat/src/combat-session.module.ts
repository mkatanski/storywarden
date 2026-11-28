import type {
  CharacterEffectExpiry,
  CharacterScope,
  RecoveryStateService
} from '@storywarden/characters';
import type { EventLogRepository } from '@storywarden/audit';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { TransactionRunner } from '@storywarden/core/database';
import type { CadenceModule } from './combat.module';
import { emptyCadenceDefinitions } from './domain/combat-definitions';
import type { CadenceSystem } from './application/ports/combat-system-source.port';
import { CadenceProjector } from './application/combat-projector';
import { CadenceService, type CadenceServiceDeps } from './application/combat.service';

/** The session the cadence session module is built for, its campaign and the pinned module. */
export type CadenceSessionScope = {
  sessionId: string;
  /** Read on every append, so events carry the turn metadata current at that moment. */
  getEventMetadata: CadenceServiceDeps['getEventMetadata'];
  transaction: TransactionRunner;
  /** The campaign whose characters progression lists, expires effects of and lets rest. */
  campaign: CampaignContext;
  system: CadenceSystem;
};

/** What the cadence session module receives: its scope and the providers it uses. */
export type CadenceSessionModuleDeps = {
  scope: CadenceSessionScope;
  cadence: CadenceModule;
  eventLog: EventLogRepository;
  characterScope: CharacterScope;
  characterEffectExpiry: CharacterEffectExpiry;
  recoveryService: RecoveryStateService;
};

/**
 * The cadence domain at session scope: the session's cadence service over the pinned module's
 * cadence definitions, or empty definitions when the module has none.
 */
export class CadenceSessionModule {
  readonly cadenceService: CadenceService;

  constructor({
    scope,
    cadence,
    eventLog,
    characterScope,
    characterEffectExpiry,
    recoveryService
  }: CadenceSessionModuleDeps) {
    const { campaign } = scope;
    const definitions = scope.system.cadence?.definitions ?? emptyCadenceDefinitions();

    this.cadenceService = new CadenceService({
      sessionId: scope.sessionId,
      progression: cadence.progression,
      cadenceState: cadence.cadenceState,
      projector: new CadenceProjector(cadence.cadenceState, definitions),
      cadenceDefinitions: definitions,
      eventLog,
      listCharacterIds: () => characterScope.listSummaries(campaign).map((summary) => summary.id),
      effectService: {
        evaluateEffectExpiry: (input) => characterEffectExpiry.evaluateEffectExpiry(input),
        expireEffects: (input) => characterEffectExpiry.expireEffects(campaign, input)
      },
      recoveryService: {
        applyRecovery: (input) => recoveryService.applyRecovery(campaign, input)
      },
      getEventMetadata: scope.getEventMetadata,
      transaction: scope.transaction
    });
  }
}
