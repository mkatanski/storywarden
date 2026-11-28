import type { SessionContext } from '@storywarden/shared/domain';
import type { CombatDefinitionsDocument } from '../../domain/combat.types';
import type { CombatStateRepository } from '../ports/combat-state.repository';

/** The combat state the commands and the side effects read. */
export type CombatStateReader = Pick<
  CombatStateRepository,
  'getEncounter' | 'listEncounterCombatants' | 'listCombatantSlots' | 'getActiveRestState'
>;

/**
 * One call of the combat service: the session it runs in, with the turn its records and events
 * belong to, and the definitions of the module the session's campaign is pinned to, read once at
 * the start of the call.
 */
export type CombatCall = {
  readonly session: SessionContext;
  readonly definitions: CombatDefinitionsDocument;
};
