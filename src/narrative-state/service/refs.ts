import type { NarrativeRef, NarrativeRefResolver, NarrativeRefStore } from './types.js';

export type NarrativeRefDeps = {
  campaignId: string;
  refs: NarrativeRefStore;
};

export type RegisterNarrativeRefInput = {
  refKind: 'npc' | 'location';
  refId: string;
  displayName: string;
  metadata?: Record<string, unknown>;
};

export function registerNarrativeRef(deps: NarrativeRefDeps, inputRef: RegisterNarrativeRefInput) {
  deps.refs.upsert({
    campaignId: deps.campaignId,
    refKind: inputRef.refKind,
    refId: inputRef.refId,
    displayName: inputRef.displayName,
    status: 'active',
    metadataJson: JSON.stringify(inputRef.metadata ?? {})
  });

  const row = deps.refs.get(deps.campaignId, inputRef.refKind, inputRef.refId);

  if (!row) {
    throw new Error(`Narrative ref not found: ${inputRef.refKind}:${inputRef.refId}`);
  }

  return row;
}

/** Checks that an optional ref points at something in the active campaign. */
export function resolveRef(resolver: NarrativeRefResolver, ref: NarrativeRef | undefined) {
  return ref ? resolver.assertResolvable(ref) : undefined;
}
