import type {
  CheckResolutionRequest,
  CheckResolutionResult,
  SaveResolutionRequest,
  SaveResolutionResult
} from '../types.js';
import { resolveAutoClassification, resolveClassification } from './classification.js';
import type { ResolutionLookup } from './lookup.js';
import { resolveParticipantTotal } from './participant.js';

export function resolveCheck(
  lookup: Pick<ResolutionLookup, 'getCheckProfile' | 'getRuntimeSubject'>,
  input: CheckResolutionRequest
): CheckResolutionResult {
  const profile = lookup.getCheckProfile(input.profileId);
  const actor = lookup.getRuntimeSubject(input.actorSubject);
  const resolved = resolveParticipantTotal(
    actor,
    input.actor,
    profile.modifier,
    profile.passive,
    null
  );
  const classification =
    input.actor.source === 'auto'
      ? resolveAutoClassification(input.requestedClassification)
      : resolveClassification(resolved.total >= input.target.value, input.requestedClassification);

  return {
    kind: 'check',
    profileId: profile.id,
    sourceOfResolution: resolved.sourceOfResolution,
    rollVisibility: resolved.rollVisibility,
    classification,
    appliedRollMode: resolved.appliedRollMode,
    reasonCode: resolved.reasonCode,
    actorSubject: input.actorSubject,
    rolls: resolved.rolls,
    modifiers: resolved.modifiers,
    total: resolved.total,
    target: input.target,
    specialFlags: resolved.specialFlags
  };
}

export function resolveSave(
  lookup: Pick<ResolutionLookup, 'getSaveProfile' | 'getRuntimeSubject'>,
  input: SaveResolutionRequest
): SaveResolutionResult {
  const profile = lookup.getSaveProfile(input.profileId);
  const actor = lookup.getRuntimeSubject(input.actorSubject);
  const resolved = resolveParticipantTotal(
    actor,
    input.actor,
    profile.modifier,
    profile.passive,
    null
  );
  const classification =
    input.actor.source === 'auto'
      ? resolveAutoClassification(input.requestedClassification)
      : resolveClassification(resolved.total >= input.target.value, input.requestedClassification);

  return {
    kind: 'save',
    profileId: profile.id,
    sourceOfResolution: resolved.sourceOfResolution,
    rollVisibility: resolved.rollVisibility,
    classification,
    appliedRollMode: resolved.appliedRollMode,
    reasonCode: resolved.reasonCode,
    actorSubject: input.actorSubject,
    rolls: resolved.rolls,
    modifiers: resolved.modifiers,
    total: resolved.total,
    target: input.target,
    specialFlags: resolved.specialFlags
  };
}
