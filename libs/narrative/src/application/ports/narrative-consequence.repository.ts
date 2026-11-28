import type { Visibility } from '@storywarden/shared/domain';
import type { NarrativeConsequenceRow } from '../../domain/narrative-consequence.types';
import type { NarrativePromotion } from '../../domain/relationship-state.types';

/** Input of `NarrativeConsequenceRepository.create`. */
export type CreateNarrativeConsequenceInput = {
  id: string;
  campaignId: string;
  kind: string;
  subjectRefKind?: string | null;
  subjectRefId?: string | null;
  targetRefKind?: string | null;
  targetRefId?: string | null;
  scope: 'scene' | 'session' | 'campaign';
  summary: string;
  detailJson: string;
  visibility: Visibility;
  promotion: NarrativePromotion;
  status: 'active' | 'resolved' | 'superseded' | 'retired';
};

/** The consequences recorded in every campaign, each with its subject, target and scope. */
export abstract class NarrativeConsequenceRepository {
  abstract create(input: CreateNarrativeConsequenceInput): void;
  abstract get(id: string): NarrativeConsequenceRow | null;
  /** Most recently updated first, then by id, descending. */
  abstract listByCampaign(campaignId: string): NarrativeConsequenceRow[];
  abstract updatePromotion(id: string, promotion: NarrativePromotion): void;
  abstract updateStatus(id: string, status: 'active' | 'resolved' | 'superseded' | 'retired'): void;
}
