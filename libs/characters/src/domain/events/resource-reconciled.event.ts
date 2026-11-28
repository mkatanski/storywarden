import type { RuntimeSubjectRef, Visibility } from '@storywarden/shared/domain';

/**
 * A reconciliation brought one resource of `subject` in line with its definition: it holds
 * `currentValue` of `maxValue`, with `visibility`. Each defined resource gets one, changed or not.
 */
export class ResourceReconciledEvent {
  constructor(
    readonly subject: RuntimeSubjectRef,
    readonly resourceId: string,
    readonly currentValue: number,
    readonly maxValue: number,
    readonly visibility: Visibility
  ) {}
}
