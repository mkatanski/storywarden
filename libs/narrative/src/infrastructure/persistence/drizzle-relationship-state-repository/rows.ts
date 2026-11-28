import { relationshipStates } from '@storywarden/core/database';
import type { RelationshipStateData } from '../../../domain/relationship-state';
import {
  relationshipStateRowSchema,
  type RelationshipStateRow
} from '../../../domain/relationship-state.types';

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

/** A stored relationship without its timestamps, as the aggregate holds it. */
export function relationshipDataOf(row: RelationshipStateRow): RelationshipStateData {
  return {
    id: row.id,
    campaignId: row.campaignId,
    kind: row.kind,
    sourceRefKind: row.sourceRefKind,
    sourceRefId: row.sourceRefId,
    targetRefKind: row.targetRefKind,
    targetRefId: row.targetRefId,
    summary: row.summary,
    visibility: row.visibility,
    promotion: row.promotion,
    status: row.status,
    strengthValue: row.strengthValue,
    rankKey: row.rankKey
  };
}
