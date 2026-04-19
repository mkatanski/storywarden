import type { CadenceDefinitionsDocument } from './types.js';

// Epic 5 contract: the first declared encounter counter is the primary encounter counter.
export function getPrimaryEncounterCounterKey(
  definitions: CadenceDefinitionsDocument
): string | null {
  return definitions.counters[0]?.id ?? null;
}

export function hasCadenceCounter(
  definitions: CadenceDefinitionsDocument,
  counterKey: string
): boolean {
  return definitions.counters.some((counter) => counter.id === counterKey);
}

export function hasTravelPace(
  definitions: CadenceDefinitionsDocument,
  paceId: string
): boolean {
  return definitions.travelPaces.some((pace) => pace.id === paceId);
}

export function getRestKindDefinition(
  definitions: CadenceDefinitionsDocument,
  restKindId: string
) {
  return definitions.restKinds.find((restKind) => restKind.id === restKindId) ?? null;
}
