import type { Visibility } from '../audit/types.js';
import type { ResourceDefinition } from './types.js';
import type { CharacterResourceStateRow } from '../db/repositories/character-resource-repository.js';

type ResourceRepoLike = {
  get(characterId: string, resourceId: string): CharacterResourceStateRow | null;
  upsert(input: {
    characterId: string;
    resourceId: string;
    currentValue: number;
    maxValue: number;
    visibility: Visibility;
  }): void;
  listByCharacter(characterId: string): CharacterResourceStateRow[];
};

export type ResourceMutationResult = {
  characterId: string;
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
  listCharacterResources(characterId: string): CharacterResourceStateRow[];
  spendResource(input: {
    characterId: string;
    resourceId: string;
    amount: number;
    reasonCode: string;
  }): ResourceMutationResult;
  restoreResource(input: {
    characterId: string;
    resourceId: string;
    amount: number;
    reasonCode: string;
  }): ResourceMutationResult;
  setResourceValue(input: {
    characterId: string;
    resourceId: string;
    value: number;
    reasonCode: string;
  }): ResourceMutationResult;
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

function assertRuntimeResourceRow(
  resourceRepo: ResourceRepoLike,
  characterId: string,
  resourceId: string
) {
  const row = resourceRepo.get(characterId, resourceId);

  if (!row) {
    throw new Error(
      `Missing runtime resource row for character ${characterId} and resource ${resourceId}`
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
  row: CharacterResourceStateRow;
  changeKind: ResourceMutationResult['changeKind'];
  reasonCode: string;
  afterCurrentValue: number;
}): ResourceMutationResult {
  return {
    characterId: input.row.characterId,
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

export function createResourceStateService(input: {
  resourceRepo: ResourceRepoLike;
  resources: ResourceDefinition[];
}): ResourceStateService {
  const resourceDefinitions = buildResourceDefinitionMap(input.resources);

  function mutateResource(mutator: {
    characterId: string;
    resourceId: string;
    reasonCode: string;
    nextCurrentValue: (row: CharacterResourceStateRow) => number;
    changeKind: ResourceMutationResult['changeKind'];
  }) {
    assertKnownResourceDefinition(resourceDefinitions, mutator.resourceId);

    const row = assertRuntimeResourceRow(
      input.resourceRepo,
      mutator.characterId,
      mutator.resourceId
    );

    const nextCurrentValue = mutator.nextCurrentValue(row);

    input.resourceRepo.upsert({
      characterId: row.characterId,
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
    listCharacterResources(characterId: string) {
      return input.resourceRepo.listByCharacter(characterId);
    },
    spendResource({ characterId, resourceId, amount, reasonCode }) {
      assertPositiveInteger(amount, 'amount');
      const normalizedReasonCode = normalizeReasonCode(reasonCode);

      return mutateResource({
        characterId,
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
    restoreResource({ characterId, resourceId, amount, reasonCode }) {
      assertPositiveInteger(amount, 'amount');
      const normalizedReasonCode = normalizeReasonCode(reasonCode);

      return mutateResource({
        characterId,
        resourceId,
        reasonCode: normalizedReasonCode,
        changeKind: 'restored',
        nextCurrentValue(row) {
          return Math.min(row.maxValue, row.currentValue + amount);
        }
      });
    },
    setResourceValue({ characterId, resourceId, value, reasonCode }) {
      const normalizedReasonCode = normalizeReasonCode(reasonCode);
      assertKnownResourceDefinition(resourceDefinitions, resourceId);

      const row = assertRuntimeResourceRow(input.resourceRepo, characterId, resourceId);
      assertValueWithinRange(value, row.maxValue);

      input.resourceRepo.upsert({
        characterId: row.characterId,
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
