import type {
  AttackResolutionRequest,
  AttackResolutionResult,
  CheckResolutionRequest,
  CheckResolutionResult,
  ContestResolutionRequest,
  ContestResolutionResult,
  ResolutionResult,
  SaveResolutionRequest,
  SaveResolutionResult
} from './types.js';
import { resolveAttack } from './service/attack.js';
import { resolveCheck, resolveSave } from './service/check-save.js';
import { resolveContest } from './service/contest.js';
import { createResolutionLookup, type ResolutionServiceOptions } from './service/lookup.js';

export function createResolutionService(options: ResolutionServiceOptions) {
  const lookup = createResolutionLookup(options);

  return {
    resolveCheck(input: CheckResolutionRequest): CheckResolutionResult {
      return resolveCheck(lookup, input);
    },

    resolveSave(input: SaveResolutionRequest): SaveResolutionResult {
      return resolveSave(lookup, input);
    },

    resolveAttack(input: AttackResolutionRequest): AttackResolutionResult {
      return resolveAttack(lookup, input);
    },

    resolveContest(input: ContestResolutionRequest): ContestResolutionResult {
      return resolveContest(lookup, input);
    }
  } satisfies {
    resolveCheck: (input: CheckResolutionRequest) => ResolutionResult;
    resolveSave: (input: SaveResolutionRequest) => ResolutionResult;
    resolveAttack: (input: AttackResolutionRequest) => ResolutionResult;
    resolveContest: (input: ContestResolutionRequest) => ResolutionResult;
  };
}
