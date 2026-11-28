import type { NarrativeRefRow } from '../../infrastructure/persistence/sqlite-narrative-ref.repository';
import type { NarrativeRef, NarrativeStateServiceDeps } from './types';

export type RegisterNarrativeRefInput = {
  refKind: 'npc' | 'location';
  refId: string;
  displayName: string;
  metadata?: Record<string, unknown>;
};

/** Registers the campaign's NPC and location refs. */
export class NarrativeRefs {
  constructor(
    private readonly campaignId: string,
    private readonly refs: NarrativeStateServiceDeps['refs']
  ) {}

  /** Adds the ref, or updates the existing one and makes it active again, and returns it. */
  register(inputRef: RegisterNarrativeRefInput): NarrativeRefRow {
    this.refs.upsert({
      campaignId: this.campaignId,
      refKind: inputRef.refKind,
      refId: inputRef.refId,
      displayName: inputRef.displayName,
      status: 'active',
      metadataJson: JSON.stringify(inputRef.metadata ?? {})
    });

    const row = this.refs.get(this.campaignId, inputRef.refKind, inputRef.refId);

    if (!row) {
      throw new Error(`Narrative ref not found: ${inputRef.refKind}:${inputRef.refId}`);
    }

    return row;
  }
}

/** Checks that an optional ref points at something in the active campaign. */
export function resolveRef(
  resolver: NarrativeStateServiceDeps['resolver'],
  ref: NarrativeRef | undefined
): NarrativeRef | undefined {
  return ref ? resolver.assertResolvable(ref) : undefined;
}
