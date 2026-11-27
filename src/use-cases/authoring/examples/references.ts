import type { ModuleDiagnostic } from '#domains/game-system/index.js';
import { checkCadenceReferences } from './cadence-references.js';
import { addExampleDiagnostic } from './example-diagnostics.js';
import {
  assertKnownCharacterId,
  assertKnownSubjectRef,
  type ExampleReferenceContext
} from './reference-context.js';
import type { ModuleExample } from './schemas.js';
import type { ExampleIdentity, ExampleKind, ExampleKnownIds, ExampleOfKind } from './types.js';

type KindReferenceCheck<K extends ExampleKind> = (
  context: ExampleReferenceContext,
  example: ExampleOfKind<K>
) => void;

function checkResolutionReferences(
  context: ExampleReferenceContext,
  example: ExampleOfKind<'resolution'>
) {
  const { knownIds, addReferenceIssue } = context;
  const profileId = example.request.payload.profileId;

  if (typeof profileId === 'string' && knownIds.profileIds && !knownIds.profileIds.has(profileId)) {
    addReferenceIssue(`Unknown resolution profile id "${profileId}"`, 'request.payload.profileId');
  }

  assertKnownSubjectRef(
    context,
    example.request.payload.actorSubject,
    'Unknown resolution actorSubject',
    'request.payload.actorSubject'
  );

  if (example.request.method === 'attack' || example.request.method === 'contest') {
    assertKnownSubjectRef(
      context,
      example.request.payload.opponentSubject,
      'Unknown resolution opponentSubject',
      'request.payload.opponentSubject'
    );
  }
}

function checkResourceReferences(
  context: ExampleReferenceContext,
  example: ExampleOfKind<'resource'>
) {
  const { knownIds, addReferenceIssue } = context;
  const resourceId = example.request.payload.resourceId;

  if (
    typeof resourceId === 'string' &&
    knownIds.resourceIds &&
    !knownIds.resourceIds.has(resourceId)
  ) {
    addReferenceIssue(`Unknown resource id "${resourceId}"`, 'request.payload.resourceId');
  }

  assertKnownCharacterId(
    context,
    example.request.payload.characterId,
    'Unknown resource characterId',
    'request.payload.characterId'
  );
}

function checkEffectReferences(context: ExampleReferenceContext, example: ExampleOfKind<'effect'>) {
  const { knownIds, addReferenceIssue } = context;

  if (example.request.method === 'apply') {
    const effectId = example.request.payload.effectId;

    if (typeof effectId === 'string' && knownIds.effectIds && !knownIds.effectIds.has(effectId)) {
      addReferenceIssue(`Unknown effect id "${effectId}"`, 'request.payload.effectId');
    }

    assertKnownCharacterId(
      context,
      example.request.payload.characterId,
      'Unknown effect characterId',
      'request.payload.characterId'
    );
  }
}

function checkRecoveryReferences(
  context: ExampleReferenceContext,
  example: ExampleOfKind<'recovery'>
) {
  const { knownIds, addReferenceIssue } = context;
  const recoveryId = example.request.payload.recoveryId;

  if (
    typeof recoveryId === 'string' &&
    knownIds.recoveryIds &&
    !knownIds.recoveryIds.has(recoveryId)
  ) {
    addReferenceIssue(`Unknown recovery id "${recoveryId}"`, 'request.payload.recoveryId');
  }

  assertKnownCharacterId(
    context,
    example.request.payload.characterId,
    'Unknown recovery characterId',
    'request.payload.characterId'
  );
}

/** Kind-specific reference checks; character examples reference nothing beyond their rule ids. */
const kindReferenceChecks: { [K in ExampleKind]?: KindReferenceCheck<K> } = {
  resolution: checkResolutionReferences,
  resource: checkResourceReferences,
  effect: checkEffectReferences,
  recovery: checkRecoveryReferences,
  cadence: checkCadenceReferences
};

function checkKindReferences<K extends ExampleKind>(
  context: ExampleReferenceContext,
  kind: K,
  example: ExampleOfKind<K>
) {
  kindReferenceChecks[kind]?.(context, example);
}

export function validateExampleReferences(input: {
  identity: ExampleIdentity;
  knownIds: ExampleKnownIds;
  example: ModuleExample;
  fileName: string;
}) {
  const diagnostics: ModuleDiagnostic[] = [];
  const knownIds = input.knownIds;
  const context: ExampleReferenceContext = {
    knownIds,
    characterIds: new Set(input.example.characters.map((character) => character.id)),
    addReferenceIssue: (message, diagnosticPath) => {
      addExampleDiagnostic(diagnostics, input.identity, input.fileName, message, diagnosticPath);
    }
  };

  for (const [index, ruleId] of input.example.ruleIds.entries()) {
    if (knownIds.ruleIds && !knownIds.ruleIds.has(ruleId)) {
      context.addReferenceIssue(`Unknown rule id "${ruleId}"`, `ruleIds[${index}]`);
    }
  }

  checkKindReferences(context, input.example.kind, input.example);

  return diagnostics;
}
