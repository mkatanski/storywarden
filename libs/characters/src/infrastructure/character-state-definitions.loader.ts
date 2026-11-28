import fs from 'node:fs';
import YAML from 'yaml';
import {
  effectsDocumentSchema,
  resourcesDocumentSchema,
  type EffectsDocument,
  type ResourcesDocument
} from '../domain/character-state.types';

type ValidationIssue = {
  path: string;
  message: string;
};

function collectionLabel(kind: 'resource' | 'recovery' | 'effect') {
  return kind === 'recovery' ? 'recoveries' : `${kind}s`;
}

function formatValidationIssues(issues: ValidationIssue[]) {
  return issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ');
}

function addDuplicateIdIssue(
  issues: ValidationIssue[],
  kind: 'resource' | 'recovery' | 'effect',
  id: string,
  firstIndex: number,
  duplicateIndex: number
) {
  const label = collectionLabel(kind);
  issues.push({
    path: `${label}[${duplicateIndex}].id`,
    message: `duplicate ${kind} id "${id}" first seen at ${label}[${firstIndex}].id`
  });
}

function collectDuplicateIdIssues(
  items: { id: string }[],
  kind: 'resource' | 'recovery' | 'effect',
  issues: ValidationIssue[]
) {
  const firstSeen = new Map<string, number>();

  items.forEach((item, index) => {
    const firstIndex = firstSeen.get(item.id);

    if (firstIndex === undefined) {
      firstSeen.set(item.id, index);
      return;
    }

    addDuplicateIdIssue(issues, kind, item.id, firstIndex, index);
  });
}

function validateDefinitionIntegrity(resources: ResourcesDocument, effects: EffectsDocument) {
  const issues: ValidationIssue[] = [];

  collectDuplicateIdIssues(resources.resources, 'resource', issues);
  collectDuplicateIdIssues(resources.recoveries, 'recovery', issues);
  collectDuplicateIdIssues(effects.effects, 'effect', issues);

  const resourceIds = new Set(resources.resources.map((resource) => resource.id));
  const recoveryIds = new Set(resources.recoveries.map((recovery) => recovery.id));
  const effectIds = new Set(effects.effects.map((effect) => effect.id));

  resources.recoveries.forEach((recovery, recoveryIndex) => {
    recovery.resourceChanges.forEach((change, changeIndex) => {
      if (!resourceIds.has(change.resourceId)) {
        issues.push({
          path: `recoveries[${recoveryIndex}].resourceChanges[${changeIndex}].resourceId`,
          message: `unknown resource id "${change.resourceId}"`
        });
      }
    });

    recovery.effectChanges.forEach((change, changeIndex) => {
      if (!effectIds.has(change.effectId)) {
        issues.push({
          path: `recoveries[${recoveryIndex}].effectChanges[${changeIndex}].effectId`,
          message: `unknown effect id "${change.effectId}"`
        });
      }
    });
  });

  effects.effects.forEach((effect, effectIndex) => {
    if (effect.duration.kind === 'until_recovery' && !recoveryIds.has(effect.duration.recoveryId)) {
      issues.push({
        path: `effects[${effectIndex}].duration.recoveryId`,
        message: `until_recovery references unknown recovery id "${effect.duration.recoveryId}"`
      });
    }
  });

  if (issues.length > 0) {
    throw new Error(`Invalid character state definitions: ${formatValidationIssues(issues)}`);
  }
}

export function loadCharacterStateDefinitions(input: {
  resourcesPath: string;
  effectsPath: string;
}): {
  resources: ResourcesDocument;
  effects: EffectsDocument;
} {
  const rawResources: unknown = YAML.parse(fs.readFileSync(input.resourcesPath, 'utf8'));
  const rawEffects: unknown = YAML.parse(fs.readFileSync(input.effectsPath, 'utf8'));

  const resources = resourcesDocumentSchema.parse(rawResources);
  const effects = effectsDocumentSchema.parse(rawEffects);

  validateDefinitionIntegrity(resources, effects);

  return {
    resources,
    effects
  };
}
