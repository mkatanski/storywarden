import type { Visibility } from '../audit/types.js';
import type { RuntimeSubjectResourceStateRow } from '../db/repositories/runtime-subject-resource-repository.js';
import type { RuntimeSubjectRef } from '../runtime-subjects/types.js';
import type { ResourceDefinition } from './types.js';

type ResourceRepoLike = {
  get(subject: RuntimeSubjectRef, resourceId: string): RuntimeSubjectResourceStateRow | null;
  upsert(input: {
    subject: RuntimeSubjectRef;
    resourceId: string;
    currentValue: number;
    maxValue: number;
    visibility: Visibility;
  }): void;
  listBySubject(subject: RuntimeSubjectRef): RuntimeSubjectResourceStateRow[];
};

export type ResourceMutationResult = {
  subject: RuntimeSubjectRef;
  characterId?: string;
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

export type ResourceStateService = {
  listResources(subject: RuntimeSubjectRef): RuntimeSubjectResourceStateRow[];
  listCharacterResources(characterId: string): RuntimeSubjectResourceStateRow[];
  spendResource(
    input:
      | {
          subject: RuntimeSubjectRef;
          resourceId: string;
          amount: number;
          reasonCode: string;
        }
      | {
          characterId: string;
          resourceId: string;
          amount: number;
          reasonCode: string;
        }
  ): ResourceMutationResult;
  restoreResource(
    input:
      | {
          subject: RuntimeSubjectRef;
          resourceId: string;
          amount: number;
          reasonCode: string;
        }
      | {
          characterId: string;
          resourceId: string;
          amount: number;
          reasonCode: string;
        }
  ): ResourceMutationResult;
  setResourceValue(
    input:
      | {
          subject: RuntimeSubjectRef;
          resourceId: string;
          value: number;
          reasonCode: string;
        }
      | {
          characterId: string;
          resourceId: string;
          value: number;
          reasonCode: string;
        }
  ): ResourceMutationResult;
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

function assertRuntimeResourceRow(
  resourceRepo: ResourceRepoLike,
  subject: RuntimeSubjectRef,
  resourceId: string
) {
  const row = resourceRepo.get(subject, resourceId);

  if (!row) {
    throw new Error(
      `Missing runtime resource row for subject ${formatSubject(subject)} and resource ${resourceId}`
    );
  }

  return row;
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
    ...(input.row.subject.kind === 'character' ? { characterId: input.row.subject.id } : {}),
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

function normalizeSubject(input: { subject: RuntimeSubjectRef } | { characterId: string }) {
  if ('subject' in input) {
    return input.subject;
  }

  return {
    kind: 'character' as const,
    id: input.characterId
  };
}

export function createResourceStateService(input: {
  resourceRepo: ResourceRepoLike;
  resources: ResourceDefinition[];
}): ResourceStateService {
  const resourceDefinitions = buildResourceDefinitionMap(input.resources);

  function mutateResource(mutator: {
    subject: RuntimeSubjectRef;
    resourceId: string;
    reasonCode: string;
    nextCurrentValue: (row: RuntimeSubjectResourceStateRow) => number;
    changeKind: ResourceMutationResult['changeKind'];
  }) {
    assertKnownResourceDefinition(resourceDefinitions, mutator.resourceId);

    const row = assertRuntimeResourceRow(input.resourceRepo, mutator.subject, mutator.resourceId);
    const nextCurrentValue = mutator.nextCurrentValue(row);

    input.resourceRepo.upsert({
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

  return {
    listResources(subject: RuntimeSubjectRef) {
      return input.resourceRepo.listBySubject(subject);
    },
    listCharacterResources(characterId: string) {
      return input.resourceRepo.listBySubject({
        kind: 'character',
        id: characterId
      });
    },
    spendResource(inputValue) {
      const subject = normalizeSubject(inputValue);
      const { resourceId, amount, reasonCode } = inputValue;
      assertPositiveInteger(amount, 'amount');
      const normalizedReasonCode = normalizeReasonCode(reasonCode);

      return mutateResource({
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
    },
    restoreResource(inputValue) {
      const subject = normalizeSubject(inputValue);
      const { resourceId, amount, reasonCode } = inputValue;
      assertPositiveInteger(amount, 'amount');
      const normalizedReasonCode = normalizeReasonCode(reasonCode);

      return mutateResource({
        subject,
        resourceId,
        reasonCode: normalizedReasonCode,
        changeKind: 'restored',
        nextCurrentValue(row) {
          return Math.min(row.maxValue, row.currentValue + amount);
        }
      });
    },
    setResourceValue(inputValue) {
      const subject = normalizeSubject(inputValue);
      const { resourceId, value, reasonCode } = inputValue;
      const normalizedReasonCode = normalizeReasonCode(reasonCode);
      assertKnownResourceDefinition(resourceDefinitions, resourceId);

      const row = assertRuntimeResourceRow(input.resourceRepo, subject, resourceId);
      assertValueWithinRange(value, row.maxValue);

      input.resourceRepo.upsert({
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
  };
}
