import type { Visibility } from '../../../audit/types.js';

export type NarrativePromotion = 'none' | 'gm_context' | 'mechanical_candidate';

export type RelationshipStateRow = {
  id: string;
  campaignId: string;
  kind: string;
  sourceRefKind: string;
  sourceRefId: string;
  targetRefKind: string;
  targetRefId: string;
  summary: string;
  visibility: Visibility;
  promotion: NarrativePromotion;
  status: 'active' | 'retired' | 'superseded';
  strengthValue: number | null;
  rankKey: string | null;
  createdAt: string;
  updatedAt: string;
};
