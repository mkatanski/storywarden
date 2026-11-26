import type { RuntimeSubjectRef } from '../runtime-subjects/types.js';
import { applyEffect, removeEffect } from './effect-state-service/apply-remove.js';
import { buildDefinitionMap } from './effect-state-service/definitions.js';
import { evaluateEffectExpiry, expireEffects } from './effect-state-service/expiry.js';
import type {
  EffectRepoLike,
  EffectStateDeps,
  EffectStateService
} from './effect-state-service/types.js';
import type { EffectDefinition } from './types.js';

export {
  parseEffectExpiryContext,
  parseEffectStateId,
  parseRuntimeDuration
} from './effect-state-service/schemas.js';
export type {
  ApplyEffectResult,
  EffectExpiryContext,
  EffectExpiryEvaluation,
  EffectStateService,
  ExpireEffectsResult,
  RemoveEffectResult,
  RuntimeDuration
} from './effect-state-service/types.js';

export function createEffectStateService(input: {
  effectRepo: EffectRepoLike;
  effectDefinitions: EffectDefinition[];
}): EffectStateService {
  const deps: EffectStateDeps = {
    effectRepo: input.effectRepo,
    definitions: buildDefinitionMap(input.effectDefinitions)
  };

  return {
    listEffects(subject: RuntimeSubjectRef) {
      return input.effectRepo.listActiveBySubject(subject);
    },
    listCharacterEffects(characterId: string) {
      return input.effectRepo.listActiveBySubject({
        kind: 'character',
        id: characterId
      });
    },
    applyEffect: (inputValue) => applyEffect(deps, inputValue),
    removeEffect: (inputValue) => removeEffect(deps, inputValue),
    evaluateEffectExpiry: (inputValue) => evaluateEffectExpiry(deps, inputValue),
    expireEffects: (inputValue) => expireEffects(deps, inputValue)
  };
}
