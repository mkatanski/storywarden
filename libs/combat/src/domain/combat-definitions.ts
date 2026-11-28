import type { CombatDefinitionsDocument } from './combat.types';
import { UnknownCombatDefinitionError } from './unknown-combat-definition.error';

type RestKindDefinition = CombatDefinitionsDocument['restKinds'][number];

/** When an action slot opens: as combat starts, as a combatant's turn starts, or each round. */
export type ActionSlotTrigger =
  CombatDefinitionsDocument['actionSlots'][number]['refreshOn'][number];

// The first declared encounter counter is the primary encounter counter.
export function getPrimaryEncounterCounterKey(
  definitions: CombatDefinitionsDocument
): string | null {
  return definitions.counters[0]?.id ?? null;
}

export function requireCounter(definitions: CombatDefinitionsDocument, counterKey: string): void {
  if (!definitions.counters.some((counter) => counter.id === counterKey)) {
    throw UnknownCombatDefinitionError.counter(counterKey);
  }
}

export function requireTravelPace(definitions: CombatDefinitionsDocument, paceId: string): void {
  if (!definitions.travelPaces.some((pace) => pace.id === paceId)) {
    throw UnknownCombatDefinitionError.travelPace(paceId);
  }
}

export function requireRestKind(
  definitions: CombatDefinitionsDocument,
  restKindId: string
): RestKindDefinition {
  const restKind = definitions.restKinds.find((candidate) => candidate.id === restKindId);

  if (!restKind) {
    throw UnknownCombatDefinitionError.restKind(restKindId);
  }

  return restKind;
}

/** The keys of the action slots that open on `trigger`, in their declared order. */
export function slotsOpenedOn(
  definitions: CombatDefinitionsDocument,
  trigger: ActionSlotTrigger
): string[] {
  return definitions.actionSlots
    .filter((slot) => slot.refreshOn.includes(trigger))
    .map((slot) => slot.id);
}

/** The definitions of a module without a `cadence` section: no counters, slots, paces or rests. */
export function emptyCombatDefinitions(): CombatDefinitionsDocument {
  return {
    initiative: undefined,
    counters: [],
    actionSlots: [],
    travelPaces: [],
    restKinds: []
  };
}
