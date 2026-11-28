import type { CampaignContext } from '@storywarden/shared/domain';
import { emptyCombatDefinitions } from '../domain/combat-definitions';
import type { CombatDefinitionsDocument } from '../domain/combat.types';
import type { CombatSystemSource } from './ports/combat-system-source.port';

/**
 * The combat definitions (the `cadence` section) of the module the campaign is pinned to, or empty
 * definitions when the module has none. No call changes them, so a handler may read them before it
 * loads the session.
 */
export function pinnedCombatDefinitions(
  systems: CombatSystemSource,
  campaign: CampaignContext
): CombatDefinitionsDocument {
  return systems.get(campaign.system).cadence?.definitions ?? emptyCombatDefinitions();
}
