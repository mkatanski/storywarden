import type { Visibility } from '@storywarden/shared/domain';
import type { NarrativeThreadRow } from '../../domain/narrative-thread.types';
import type { NarrativePromotion } from '../../domain/relationship-state.types';

/** Input of `NarrativeThreadRepository.create`. */
export type CreateNarrativeThreadInput = {
  id: string;
  campaignId: string;
  kind: string;
  title: string;
  subjectRefKind?: string | null;
  subjectRefId?: string | null;
  targetRefKind?: string | null;
  targetRefId?: string | null;
  summary: string;
  visibility: Visibility;
  promotion: NarrativePromotion;
  status: 'open' | 'advanced' | 'resolved' | 'closed' | 'superseded';
};

/** Input of `NarrativeThreadRepository.update`. */
export type UpdateNarrativeThreadInput = {
  id: string;
  title: string;
  summary: string;
  status: 'open' | 'advanced' | 'resolved' | 'closed' | 'superseded';
};

/** The story threads of every campaign, each with its subject and target refs. */
export abstract class NarrativeThreadRepository {
  abstract create(input: CreateNarrativeThreadInput): void;
  abstract get(id: string): NarrativeThreadRow | null;
  /** Most recently updated first, then by id, descending. */
  abstract listByCampaign(campaignId: string): NarrativeThreadRow[];
  /** Sets the thread's title, summary and status. */
  abstract update(input: UpdateNarrativeThreadInput): void;
  abstract updatePromotion(id: string, promotion: NarrativePromotion): void;
  abstract updateStatus(
    id: string,
    status: 'open' | 'advanced' | 'resolved' | 'closed' | 'superseded'
  ): void;
}
