import type { RequestedClassification, ResolutionClassification } from '../../domain/check.types';

export function resolveClassification(
  passed: boolean,
  requestedClassification?: RequestedClassification
): ResolutionClassification {
  if (!passed) {
    if (requestedClassification === 'success_with_cost') {
      throw new Error('success_with_cost is only valid on a successful resolution');
    }

    return 'failure' as const;
  }

  return requestedClassification ?? 'success';
}

export function resolveAutoClassification(
  requestedClassification?: RequestedClassification
): ResolutionClassification {
  return requestedClassification ?? 'success';
}
