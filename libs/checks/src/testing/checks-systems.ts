import type { CampaignContext, SessionContext, SystemModulePin } from '@storywarden/shared/domain';
import {
  ChecksSystemSource,
  type ChecksSystem
} from '../application/ports/checks-system-source.port';

/** The pin of a spec's campaign: `example-fantasy@0.2.0`. */
export const checksPin: SystemModulePin = {
  systemModuleId: 'example-fantasy',
  systemModuleVersion: '0.2.0'
};

/** The campaign a spec resolves checks in, pinned to `checksPin`. */
export const checksCampaign: CampaignContext = { campaignId: 'campaign-1', system: checksPin };

/** A session of `checksCampaign`, in a turn. */
export const checksSession: SessionContext = {
  ...checksCampaign,
  sessionId: 'session-1',
  turn: { turnId: 'turn-1', policyVersionId: 1 }
};

/**
 * The system source game-systems binds, over one module a spec hands in: it answers `pin` (by
 * default `checksPin`), and any other pin throws.
 */
export class StaticChecksSystemSource extends ChecksSystemSource {
  constructor(
    private readonly system: ChecksSystem,
    private readonly pin: SystemModulePin = checksPin
  ) {
    super();
  }

  override get(pin: SystemModulePin): ChecksSystem {
    if (
      pin.systemModuleId !== this.pin.systemModuleId ||
      pin.systemModuleVersion !== this.pin.systemModuleVersion
    ) {
      throw new Error(
        `No system module ${pin.systemModuleId}@${pin.systemModuleVersion} in this spec`
      );
    }

    return this.system;
  }
}
