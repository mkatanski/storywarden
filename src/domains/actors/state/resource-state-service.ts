import type { Visibility } from '#shared/visibility.js';
import type {
  RuntimeSubjectResourceRepository,
  RuntimeSubjectResourceStateRow
} from './runtime-subject-resource-repository.js';
import type { RuntimeSubjectRef } from '../runtime-subject.js';
import type { ResourceDefinition } from './types.js';

/** The resource rows `ResourceStateService` reads and writes. */
type ResourceRows = Pick<RuntimeSubjectResourceRepository, 'get' | 'upsert' | 'listBySubject'>;

export type ResourceMutationResult = {
  subject: RuntimeSubjectRef;
  resourceId: string;
  changeKind: 'spent' | 'restored' | 'set';
  before: {
    currentValue: number;
    maxValue: number;
  };
  after: {
    currentValue: number;
    maxValue: number;
  };
  reasonCode: string;
  visibility: Visibility;
};

/** Input of `ResourceStateService.spendResource` and `restoreResource`. */
export type ResourceAmountChangeInput = {
  subject: RuntimeSubjectRef;
  resourceId: string;
  amount: number;
  reasonCode: string;
};

/** Input of `ResourceStateService.setResourceValue`. */
export type SetResourceValueInput = {
  subject: RuntimeSubjectRef;
  resourceId: string;
  value: number;
  reasonCode: string;
};

type ResourceMutation = {
  subject: RuntimeSubjectRef;
  resourceId: string;
  reasonCode: string;
  nextCurrentValue: (row: RuntimeSubjectResourceStateRow) => number;
  changeKind: ResourceMutationResult['changeKind'];
};

export function normalizeReasonCode(reasonCode: unknown) {
  if (typeof reasonCode !== 'string') {
    throw new Error('reasonCode must be a non-empty string');
  }

  const normalizedReasonCode = reasonCode.trim();

  if (normalizedReasonCode.length === 0) {
    throw new Error('reasonCode must be a non-empty string');
  }

  return normalizedReasonCode;
}

function buildResourceDefinitionMap(resources: ResourceDefinition[]) {
  return new Map(resources.map((resource) => [resource.id, resource] as const));
}

function assertKnownResourceDefinition(
  definitions: Map<string, ResourceDefinition>,
  resourceId: string
) {
  const definition = definitions.get(resourceId);

  if (!definition) {
    throw new Error(`Unknown resource definition: ${resourceId}`);
  }

  return definition;
}

function formatSubject(subject: RuntimeSubjectRef) {
  return `${subject.kind}:${subject.id}`;
}

function assertPositiveInteger(amount: number, label: string) {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new Error(`${label} must be a positive integer`);
  }
}

function assertValueWithinRange(value: number, maxValue: number) {
  if (!Number.isInteger(value) || value < 0 || value > maxValue) {
    throw new Error(`value must be between 0 and ${maxValue}`);
  }
}

function buildMutationResult(input: {
  row: RuntimeSubjectResourceStateRow;
  changeKind: ResourceMutationResult['changeKind'];
  reasonCode: string;
  afterCurrentValue: number;
}): ResourceMutationResult {
  return {
    subject: input.row.subject,
    resourceId: input.row.resourceId,
    changeKind: input.changeKind,
    before: {
      currentValue: input.row.currentValue,
      maxValue: input.row.maxValue
    },
    after: {
      currentValue: input.afterCurrentValue,
      maxValue: input.row.maxValue
    },
    reasonCode: input.reasonCode,
    visibility: input.row.visibility
  };
}

/**
 * Spends, restores and sets the runtime resources of a subject against the campaign's resource
 * definitions. A restore stops at the maximum; a spend or a set outside the range throws.
 */
export class ResourceStateService {
  private readonly resourceDefinitions: Map<string, ResourceDefinition>;

  constructor(
    private readonly resourceRepo: ResourceRows,
    resources: ResourceDefinition[]
  ) {
    this.resourceDefinitions = buildResourceDefinitionMap(resources);
  }

  listResources(subject: RuntimeSubjectRef): RuntimeSubjectResourceStateRow[] {
    return this.resourceRepo.listBySubject(subject);
  }

  spendResource({
    subject,
    resourceId,
    amount,
    reasonCode
  }: ResourceAmountChangeInput): ResourceMutationResult {
    assertPositiveInteger(amount, 'amount');
    const normalizedReasonCode = normalizeReasonCode(reasonCode);

    return this.mutateResource({
      subject,
      resourceId,
      reasonCode: normalizedReasonCode,
      changeKind: 'spent',
      nextCurrentValue(row) {
        if (amount > row.currentValue) {
          throw new Error(
            `Cannot spend ${amount} from ${resourceId}; current value is ${row.currentValue}`
          );
        }

        return row.currentValue - amount;
      }
    });
  }

  restoreResource({
    subject,
    resourceId,
    amount,
    reasonCode
  }: ResourceAmountChangeInput): ResourceMutationResult {
    assertPositiveInteger(amount, 'amount');
    const normalizedReasonCode = normalizeReasonCode(reasonCode);

    return this.mutateResource({
      subject,
      resourceId,
      reasonCode: normalizedReasonCode,
      changeKind: 'restored',
      nextCurrentValue(row) {
        return Math.min(row.maxValue, row.currentValue + amount);
      }
    });
  }

  setResourceValue({
    subject,
    resourceId,
    value,
    reasonCode
  }: SetResourceValueInput): ResourceMutationResult {
    const normalizedReasonCode = normalizeReasonCode(reasonCode);
    assertKnownResourceDefinition(this.resourceDefinitions, resourceId);

    const row = this.assertRuntimeResourceRow(subject, resourceId);
    assertValueWithinRange(value, row.maxValue);

    this.resourceRepo.upsert({
      subject: row.subject,
      resourceId: row.resourceId,
      currentValue: value,
      maxValue: row.maxValue,
      visibility: row.visibility
    });

    return buildMutationResult({
      row,
      changeKind: 'set',
      reasonCode: normalizedReasonCode,
      afterCurrentValue: value
    });
  }

  private mutateResource(mutator: ResourceMutation): ResourceMutationResult {
    assertKnownResourceDefinition(this.resourceDefinitions, mutator.resourceId);

    const row = this.assertRuntimeResourceRow(mutator.subject, mutator.resourceId);
    const nextCurrentValue = mutator.nextCurrentValue(row);

    this.resourceRepo.upsert({
      subject: row.subject,
      resourceId: row.resourceId,
      currentValue: nextCurrentValue,
      maxValue: row.maxValue,
      visibility: row.visibility
    });

    return buildMutationResult({
      row,
      changeKind: mutator.changeKind,
      reasonCode: mutator.reasonCode,
      afterCurrentValue: nextCurrentValue
    });
  }

  private assertRuntimeResourceRow(
    subject: RuntimeSubjectRef,
    resourceId: string
  ): RuntimeSubjectResourceStateRow {
    const row = this.resourceRepo.get(subject, resourceId);

    if (!row) {
      throw new Error(
        `Missing runtime resource row for subject ${formatSubject(subject)} and resource ${resourceId}`
      );
    }

    return row;
  }
}

/** Migration wrapper for SW-65: composition and tests still call it. Removed with the other `createX` wrappers. */
export function createResourceStateService(input: {
  resourceRepo: ResourceRows;
  resources: ResourceDefinition[];
}): ResourceStateService {
  return new ResourceStateService(input.resourceRepo, input.resources);
}
