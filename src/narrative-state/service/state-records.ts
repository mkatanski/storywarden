import type {
  NarrativeConsequenceStore,
  NarrativeStateRow,
  NarrativeStateType,
  NarrativeThreadStore,
  RelationshipStateStore
} from './types.js';

/** The campaign's relationship, consequence and thread stores. */
export type StateRecordDeps = {
  campaignId: string;
  relationships: RelationshipStateStore;
  consequences: NarrativeConsequenceStore;
  threads: NarrativeThreadStore;
};

/** Loads a state row of the given type, or throws if the active campaign has none with that id. */
export function getStateRecord(
  deps: StateRecordDeps,
  stateType: NarrativeStateType,
  stateId: string
): NarrativeStateRow {
  if (stateType === 'relationship') {
    const row = deps.relationships.get(stateId);

    if (!row || row.campaignId !== deps.campaignId) {
      throw new Error(`Narrative relationship not found: ${stateId}`);
    }

    return row;
  }

  if (stateType === 'consequence') {
    const row = deps.consequences.get(stateId);

    if (!row || row.campaignId !== deps.campaignId) {
      throw new Error(`Narrative consequence not found: ${stateId}`);
    }

    return row;
  }

  const row = deps.threads.get(stateId);

  if (!row || row.campaignId !== deps.campaignId) {
    throw new Error(`Narrative thread not found: ${stateId}`);
  }

  return row;
}

/** Finds a state row of any type in the active campaign. */
export function getAnyStateRecord(
  deps: StateRecordDeps,
  stateId: string
): NarrativeStateRow | null {
  const relationship = deps.relationships.get(stateId);

  if (relationship?.campaignId === deps.campaignId) {
    return relationship;
  }

  const consequence = deps.consequences.get(stateId);

  if (consequence?.campaignId === deps.campaignId) {
    return consequence;
  }

  const thread = deps.threads.get(stateId);

  if (thread?.campaignId === deps.campaignId) {
    return thread;
  }

  return null;
}

export function listNarrativeState(deps: StateRecordDeps) {
  return {
    relationships: deps.relationships.listByCampaign(deps.campaignId),
    consequences: deps.consequences.listByCampaign(deps.campaignId),
    threads: deps.threads.listByCampaign(deps.campaignId)
  };
}
