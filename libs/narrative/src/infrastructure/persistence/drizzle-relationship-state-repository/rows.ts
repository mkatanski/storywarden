import { relationshipStates } from '@storywarden/core/database';
import { relationshipStateRowSchema } from '../../../domain/relationship-state.types';

/** A `relationship_states` row selected with `RELATIONSHIP_STATE_COLUMNS`. */
export const relationshipStateRow = {
  label: 'relationship state',
  row: relationshipStateRowSchema
};

export const RELATIONSHIP_STATE_COLUMNS = {
  id: relationshipStates.id,
  campaignId: relationshipStates.campaignId,
  kind: relationshipStates.kind,
  sourceRefKind: relationshipStates.sourceRefKind,
  sourceRefId: relationshipStates.sourceRefId,
  targetRefKind: relationshipStates.targetRefKind,
  targetRefId: relationshipStates.targetRefId,
  summary: relationshipStates.summary,
  visibility: relationshipStates.visibility,
  promotion: relationshipStates.promotion,
  status: relationshipStates.status,
  strengthValue: relationshipStates.strengthValue,
  rankKey: relationshipStates.rankKey,
  createdAt: relationshipStates.createdAt,
  updatedAt: relationshipStates.updatedAt
};
