import type { CampaignContext } from '@storywarden/shared/domain';
import type { NarrativeRefRow } from '../../domain/narrative-ref.types';
import type { NarrativeRef, NarrativeStateServiceDeps } from './types';

export type RegisterNarrativeRefInput = {
  refKind: 'npc' | 'location';
  refId: string;
  displayName: string;
  metadata?: Record<string, unknown>;
};

/** Registers each campaign's NPC and location refs. */
export class NarrativeRefs {
  constructor(private readonly refs: NarrativeStateServiceDeps['refs']) {}

  /** Adds the ref, or updates the existing one and makes it active again, and returns it. */
  register(campaign: CampaignContext, inputRef: RegisterNarrativeRefInput): NarrativeRefRow {
    const { campaignId } = campaign;

    this.refs.upsert({
      campaignId,
      refKind: inputRef.refKind,
      refId: inputRef.refId,
      displayName: inputRef.displayName,
      status: 'active',
      metadataJson: JSON.stringify(inputRef.metadata ?? {})
    });

    const row = this.refs.get(campaignId, inputRef.refKind, inputRef.refId);

    if (!row) {
      throw new Error(`Narrative ref not found: ${inputRef.refKind}:${inputRef.refId}`);
    }

    return row;
  }
}

/** Checks that an optional ref points at something in the campaign. */
export function resolveRef(
  resolver: NarrativeStateServiceDeps['resolver'],
  campaign: CampaignContext,
  ref: NarrativeRef | undefined
): NarrativeRef | undefined {
  return ref ? resolver.assertResolvable(campaign, ref) : undefined;
}
