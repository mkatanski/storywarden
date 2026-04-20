import { randomUUID } from 'node:crypto';
import { Ajv } from 'ajv';
import type { Visibility } from '../audit/types.js';
import type { NarrativeConsequenceRow } from '../db/repositories/narrative-consequence-repository.js';
import type { NarrativeRefRow } from '../db/repositories/narrative-ref-repository.js';
import type { NarrativeThreadRow } from '../db/repositories/narrative-thread-repository.js';
import type {
  NarrativePromotion,
  RelationshipStateRow
} from '../db/repositories/relationship-state-repository.js';
import type { NarrativeDefinitionsDocument } from './types.js';

export type NarrativeRef =
  | { kind: 'character'; id: string }
  | { kind: 'npc'; id: string }
  | { kind: 'location'; id: string }
  | { kind: 'campaign'; id: string };

type NarrativeStateType = 'relationship' | 'consequence' | 'thread';
type NarrativeTerminalStatus = 'resolved' | 'superseded' | 'retired' | 'closed';

type VisibilityPolicyDefinition = {
  defaultVisibility: Visibility;
  allowVisibilityOverride?: boolean;
  allowedVisibilityOverrides?: Visibility[];
};

type NarrativeStateRow =
  | RelationshipStateRow
  | NarrativeConsequenceRow
  | NarrativeThreadRow;

function assertVisibilityAllowed(
  definition: VisibilityPolicyDefinition,
  requested: Visibility
) {
  if (requested === definition.defaultVisibility) {
    return;
  }

  if (definition.allowedVisibilityOverrides !== undefined) {
    if (!definition.allowedVisibilityOverrides.includes(requested)) {
      throw new Error('Invalid visibility override for kind');
    }

    return;
  }

  if (definition.allowVisibilityOverride !== true) {
    throw new Error('Invalid visibility override for kind');
  }
}

function assertTerminalStatusAllowed(
  stateType: NarrativeStateType,
  terminalStatus: NarrativeTerminalStatus
) {
  const allowed = {
    relationship: ['retired', 'superseded'],
    consequence: ['resolved', 'superseded', 'retired'],
    thread: ['resolved', 'closed', 'superseded']
  } as const;

  if (!allowed[stateType].includes(terminalStatus as never)) {
    throw new Error(`Invalid terminal transition for ${stateType}`);
  }
}

function defaultVisibility(requested: Visibility | undefined) {
  return requested ?? 'public';
}

function formatAjvErrors(errors: Array<{ instancePath?: string; message?: string }>) {
  return errors
    .map((error) => `${error.instancePath || '/'} ${error.message ?? 'invalid'}`)
    .join('; ');
}

export function createNarrativeStateService(input: {
  campaignId: string;
  definitions?: NarrativeDefinitionsDocument;
  resolver: {
    assertResolvable(ref: NarrativeRef): NarrativeRef;
  };
  refs: {
    upsert(input: {
      campaignId: string;
      refKind: 'npc' | 'location';
      refId: string;
      displayName: string;
      status: 'active' | 'retired';
      metadataJson: string;
    }): void;
    get(
      campaignId: string,
      refKind: 'npc' | 'location',
      refId: string
    ): NarrativeRefRow | null;
  };
  relationships: {
    upsert(input: {
      id: string;
      campaignId: string;
      kind: string;
      sourceRefKind: string;
      sourceRefId: string;
      targetRefKind: string;
      targetRefId: string;
      summary: string;
      visibility: Visibility;
      promotion: NarrativePromotion;
      status: 'active' | 'retired' | 'superseded';
      strengthValue?: number | null;
      rankKey?: string | null;
    }): RelationshipStateRow;
    get(id: string): RelationshipStateRow | null;
    listByCampaign(campaignId: string): RelationshipStateRow[];
    updatePromotion(id: string, promotion: NarrativePromotion): void;
    updateStatus(id: string, status: 'active' | 'retired' | 'superseded'): void;
  };
  consequences: {
    create(input: {
      id: string;
      campaignId: string;
      kind: string;
      subjectRefKind?: string | null;
      subjectRefId?: string | null;
      targetRefKind?: string | null;
      targetRefId?: string | null;
      scope: 'scene' | 'session' | 'campaign';
      summary: string;
      detailJson: string;
      visibility: Visibility;
      promotion: NarrativePromotion;
      status: 'active' | 'resolved' | 'superseded' | 'retired';
    }): void;
    get(id: string): NarrativeConsequenceRow | null;
    listByCampaign(campaignId: string): NarrativeConsequenceRow[];
    updatePromotion(id: string, promotion: NarrativePromotion): void;
    updateStatus(id: string, status: 'active' | 'resolved' | 'superseded' | 'retired'): void;
  };
  threads: {
    create(input: {
      id: string;
      campaignId: string;
      kind: string;
      title: string;
      subjectRefKind?: string | null;
      subjectRefId?: string | null;
      targetRefKind?: string | null;
      targetRefId?: string | null;
      summary: string;
      visibility: Visibility;
      promotion: NarrativePromotion;
      status: 'open' | 'advanced' | 'resolved' | 'closed' | 'superseded';
    }): void;
    get(id: string): NarrativeThreadRow | null;
    listByCampaign(campaignId: string): NarrativeThreadRow[];
    update(input: {
      id: string;
      title: string;
      summary: string;
      status: 'open' | 'advanced' | 'resolved' | 'closed' | 'superseded';
    }): void;
    updatePromotion(id: string, promotion: NarrativePromotion): void;
    updateStatus(id: string, status: 'open' | 'advanced' | 'resolved' | 'closed' | 'superseded'): void;
  };
}) {
  const relationshipKinds = new Map(
    (input.definitions?.relationshipKinds ?? []).map((definition) => [definition.id, definition] as const)
  );
  const consequenceKinds = new Map(
    (input.definitions?.consequenceKinds ?? []).map((definition) => [definition.id, definition] as const)
  );
  const detailSchemaValidators = (() => {
    if (!input.definitions) {
      return new Map<string, ReturnType<Ajv['compile']>>();
    }

    const ajv = new Ajv({
      allErrors: true,
      strict: true
    });

    return new Map(
      Object.entries(input.definitions.detailSchemas).map(([schemaId, schema]) => [
        schemaId,
        ajv.compile(schema)
      ] as const)
    );
  })();
  const threadKinds = new Map(
    (input.definitions?.threadKinds ?? []).map((definition) => [definition.id, definition] as const)
  );

  function resolveRef(ref: NarrativeRef | undefined) {
    return ref ? input.resolver.assertResolvable(ref) : undefined;
  }

  function refKindAllowed(
    allowedKinds: readonly NarrativeRef['kind'][],
    ref: NarrativeRef | undefined
  ) {
    return !ref || allowedKinds.includes(ref.kind);
  }

  function compareNarrativeRefs(left: NarrativeRef, right: NarrativeRef) {
    return left.kind.localeCompare(right.kind) || left.id.localeCompare(right.id);
  }

  function assertReasonCode(reasonCode: string) {
    if (reasonCode.trim().length === 0) {
      throw new Error('resolveNarrativeState requires a non-empty reasonCode');
    }
  }

  function findRelationshipByNaturalKey(inputRef: {
    kind: string;
    source: NarrativeRef;
    target: NarrativeRef;
  }) {
    return input.relationships.listByCampaign(input.campaignId).find((row) => {
      return (
        row.kind === inputRef.kind &&
        row.sourceRefKind === inputRef.source.kind &&
        row.sourceRefId === inputRef.source.id &&
        row.targetRefKind === inputRef.target.kind &&
        row.targetRefId === inputRef.target.id
      );
    });
  }

  function relationshipDefinition(kind: string) {
    if (!input.definitions) {
      return null;
    }

    const definition = relationshipKinds.get(kind);

    if (!definition) {
      throw new Error(`Unknown relationship kind: ${kind}`);
    }

    return definition;
  }

  function consequenceDefinition(kind: string) {
    if (!input.definitions) {
      return null;
    }

    const definition = consequenceKinds.get(kind);

    if (!definition) {
      throw new Error(`Unknown consequence kind: ${kind}`);
    }

    return definition;
  }

  function threadDefinition(kind: string) {
    if (!input.definitions) {
      return null;
    }

    const definition = threadKinds.get(kind);

    if (!definition) {
      throw new Error(`Unknown thread kind: ${kind}`);
    }

    return definition;
  }

  function assertRoleRefKind(
    role: 'source' | 'target' | 'subject',
    kindId: string,
    allowedKinds: readonly NarrativeRef['kind'][],
    ref: NarrativeRef | undefined
  ) {
    if (!ref || allowedKinds.includes(ref.kind)) {
      return;
    }

    throw new Error(`Invalid ${role} ref kind "${ref.kind}" for ${kindId}`);
  }

  function resolveRelationshipEndpoints(
    kind: string,
    definition: ReturnType<typeof relationshipDefinition>,
    source: NarrativeRef,
    target: NarrativeRef
  ) {
    if (!definition) {
      return { source, target };
    }

    const directAllowed =
      refKindAllowed(definition.sourceKinds, source) &&
      refKindAllowed(definition.targetKinds, target);

    if (definition.directional) {
      if (!directAllowed) {
        assertRoleRefKind(
          'source',
          `relationship kind "${kind}"`,
          definition.sourceKinds,
          source
        );
        assertRoleRefKind(
          'target',
          `relationship kind "${kind}"`,
          definition.targetKinds,
          target
        );
      }

      return { source, target };
    }

    const reverseAllowed =
      refKindAllowed(definition.sourceKinds, target) &&
      refKindAllowed(definition.targetKinds, source);

    if (!directAllowed && !reverseAllowed) {
      throw new Error(
        `Invalid ref kinds "${source.kind}" and "${target.kind}" for relationship kind "${kind}"`
      );
    }

    if (directAllowed && reverseAllowed) {
      return compareNarrativeRefs(source, target) <= 0
        ? { source, target }
        : { source: target, target: source };
    }

    return directAllowed ? { source, target } : { source: target, target: source };
  }

  function assertRelationshipValueMode(
    kind: string,
    definition: ReturnType<typeof relationshipDefinition>,
    relationship: {
      strengthValue?: number;
      rankKey?: string;
    }
  ) {
    if (!definition) {
      return;
    }

    switch (definition.valueMode) {
      case 'none':
        if (
          relationship.strengthValue !== undefined ||
          relationship.rankKey !== undefined
        ) {
          throw new Error(
            `Relationship kind "${kind}" does not allow numeric or ranked values`
          );
        }
        return;
      case 'integer':
        if (relationship.rankKey !== undefined) {
          throw new Error(`Relationship kind "${kind}" does not allow rankKey`);
        }

        if (
          relationship.strengthValue !== undefined &&
          !Number.isInteger(relationship.strengthValue)
        ) {
          throw new Error(`Relationship kind "${kind}" requires an integer strengthValue`);
        }
        return;
      case 'rank':
        if (relationship.strengthValue !== undefined) {
          throw new Error(`Relationship kind "${kind}" does not allow strengthValue`);
        }
        return;
    }
  }

  function assertConsequenceDetailMatchesSchema(
    kind: string,
    definition: ReturnType<typeof consequenceDefinition>,
    detail: Record<string, unknown>
  ) {
    if (!definition) {
      return;
    }

    const validate = detailSchemaValidators.get(definition.detailSchema);

    if (!validate) {
      throw new Error(
        `Missing detail schema "${definition.detailSchema}" for consequence kind "${kind}"`
      );
    }

    if (validate(detail)) {
      return;
    }

    throw new Error(
      `Narrative consequence detail validation failed for kind "${kind}": ${formatAjvErrors(
        validate.errors ?? []
      )}`
    );
  }

  function resolveVisibility(
    requested: Visibility | undefined,
    definition: VisibilityPolicyDefinition | null
  ) {
    if (!definition) {
      return defaultVisibility(requested);
    }

    const visibility = requested ?? definition.defaultVisibility;
    assertVisibilityAllowed(definition, visibility);
    return visibility;
  }

  function getStateRecord(
    stateType: NarrativeStateType,
    stateId: string
  ): NarrativeStateRow {
    if (stateType === 'relationship') {
      const row = input.relationships.get(stateId);

      if (!row || row.campaignId !== input.campaignId) {
        throw new Error(`Narrative relationship not found: ${stateId}`);
      }

      return row;
    }

    if (stateType === 'consequence') {
      const row = input.consequences.get(stateId);

      if (!row || row.campaignId !== input.campaignId) {
        throw new Error(`Narrative consequence not found: ${stateId}`);
      }

      return row;
    }

    const row = input.threads.get(stateId);

    if (!row || row.campaignId !== input.campaignId) {
      throw new Error(`Narrative thread not found: ${stateId}`);
    }

    return row;
  }

  function getAnyStateRecord(stateId: string): NarrativeStateRow | null {
    const relationship = input.relationships.get(stateId);

    if (relationship?.campaignId === input.campaignId) {
      return relationship;
    }

    const consequence = input.consequences.get(stateId);

    if (consequence?.campaignId === input.campaignId) {
      return consequence;
    }

    const thread = input.threads.get(stateId);

    if (thread?.campaignId === input.campaignId) {
      return thread;
    }

    return null;
  }

  function assertThreadIdentityMatches(
    existing: NarrativeThreadRow,
    inputThread: {
      kind: string;
      subject?: NarrativeRef;
      target?: NarrativeRef;
      visibility?: Visibility;
      promotion?: NarrativePromotion;
    }
  ) {
    if (inputThread.kind !== existing.kind) {
      throw new Error(`Cannot change thread kind for ${existing.id}`);
    }

    if (
      inputThread.subject &&
      (inputThread.subject.kind !== existing.subjectRefKind ||
        inputThread.subject.id !== existing.subjectRefId)
    ) {
      throw new Error(`Cannot change thread subject for ${existing.id}`);
    }

    if (
      inputThread.target &&
      (inputThread.target.kind !== existing.targetRefKind ||
        inputThread.target.id !== existing.targetRefId)
    ) {
      throw new Error(`Cannot change thread target for ${existing.id}`);
    }

    if (
      inputThread.visibility !== undefined &&
      inputThread.visibility !== existing.visibility
    ) {
      throw new Error(`Cannot change thread visibility for ${existing.id}`);
    }

    if (
      inputThread.promotion !== undefined &&
      inputThread.promotion !== existing.promotion
    ) {
      throw new Error(`Cannot change thread promotion for ${existing.id}`);
    }
  }

  function updatePromotion(
    stateType: NarrativeStateType,
    stateId: string,
    promotion: NarrativePromotion
  ) {
    if (stateType === 'relationship') {
      input.relationships.updatePromotion(stateId, promotion);
      return input.relationships.get(stateId);
    }

    if (stateType === 'consequence') {
      input.consequences.updatePromotion(stateId, promotion);
      return input.consequences.get(stateId);
    }

    input.threads.updatePromotion(stateId, promotion);
    return input.threads.get(stateId);
  }

  return {
    registerNarrativeRef(inputRef: {
      refKind: 'npc' | 'location';
      refId: string;
      displayName: string;
      metadata?: Record<string, unknown>;
    }) {
      input.refs.upsert({
        campaignId: input.campaignId,
        refKind: inputRef.refKind,
        refId: inputRef.refId,
        displayName: inputRef.displayName,
        status: 'active',
        metadataJson: JSON.stringify(inputRef.metadata ?? {})
      });

      const row = input.refs.get(input.campaignId, inputRef.refKind, inputRef.refId);

      if (!row) {
        throw new Error(`Narrative ref not found: ${inputRef.refKind}:${inputRef.refId}`);
      }

      return row;
    },
    upsertRelationshipState(relationship: {
      kind: string;
      source: NarrativeRef;
      target: NarrativeRef;
      summary: string;
      visibility?: Visibility;
      promotion?: NarrativePromotion;
      strengthValue?: number;
      rankKey?: string;
    }) {
      const source = resolveRef(relationship.source)!;
      const target = resolveRef(relationship.target)!;
      const definition = relationshipDefinition(relationship.kind);

      const normalized = resolveRelationshipEndpoints(
        relationship.kind,
        definition,
        source,
        target
      );
      assertRelationshipValueMode(relationship.kind, definition, relationship);

      const existing = findRelationshipByNaturalKey({
        kind: relationship.kind,
        source: normalized.source,
        target: normalized.target
      });
      const nextPromotion = existing?.promotion ?? relationship.promotion ?? 'none';
      const nextStatus = existing?.status ?? 'active';

      return input.relationships.upsert({
        id: existing?.id ?? randomUUID(),
        campaignId: input.campaignId,
        kind: relationship.kind,
        sourceRefKind: normalized.source.kind,
        sourceRefId: normalized.source.id,
        targetRefKind: normalized.target.kind,
        targetRefId: normalized.target.id,
        summary: relationship.summary,
        visibility: existing?.visibility ?? resolveVisibility(relationship.visibility, definition),
        promotion: nextPromotion,
        status: nextStatus,
        strengthValue: relationship.strengthValue ?? null,
        rankKey: relationship.rankKey ?? null
      });
    },
    recordNarrativeConsequence(consequence: {
      kind: string;
      subject?: NarrativeRef;
      target?: NarrativeRef;
      scope: 'scene' | 'session' | 'campaign';
      summary: string;
      detail: Record<string, unknown>;
      visibility?: Visibility;
      promotion?: NarrativePromotion;
    }) {
      const subject = resolveRef(consequence.subject);
      const target = resolveRef(consequence.target);
      const definition = consequenceDefinition(consequence.kind);

      if (definition) {
        assertRoleRefKind('subject', `consequence kind "${consequence.kind}"`, definition.subjectKinds, subject);
        assertRoleRefKind('target', `consequence kind "${consequence.kind}"`, definition.targetKinds, target);

        if (!definition.scopes.includes(consequence.scope)) {
          throw new Error(`Invalid scope "${consequence.scope}" for consequence kind "${consequence.kind}"`);
        }
      }

      assertConsequenceDetailMatchesSchema(
        consequence.kind,
        definition,
        consequence.detail
      );

      const id = randomUUID();
      input.consequences.create({
        id,
        campaignId: input.campaignId,
        kind: consequence.kind,
        subjectRefKind: subject?.kind ?? null,
        subjectRefId: subject?.id ?? null,
        targetRefKind: target?.kind ?? null,
        targetRefId: target?.id ?? null,
        scope: consequence.scope,
        summary: consequence.summary,
        detailJson: JSON.stringify(consequence.detail),
        visibility: resolveVisibility(consequence.visibility, definition),
        promotion: consequence.promotion ?? 'none',
        status: 'active'
      });

      const row = input.consequences.get(id);

      if (!row) {
        throw new Error(`Narrative consequence not found: ${id}`);
      }

      return row;
    },
    advanceNarrativeThread(thread: {
      threadId?: string;
      kind: string;
      title: string;
      subject?: NarrativeRef;
      target?: NarrativeRef;
      summary: string;
      visibility?: Visibility;
      promotion?: NarrativePromotion;
      nextStatus?: 'open' | 'advanced';
    }) {
      const subject = resolveRef(thread.subject);
      const target = resolveRef(thread.target);

      if (thread.threadId) {
        const existing = getStateRecord('thread', thread.threadId) as NarrativeThreadRow;
        assertThreadIdentityMatches(existing, {
          kind: thread.kind,
          subject,
          target,
          visibility: thread.visibility,
          promotion: thread.promotion
        });

        input.threads.update({
          id: thread.threadId,
          title: thread.title,
          summary: thread.summary,
          status: thread.nextStatus ?? existing.status
        });

        const updated = input.threads.get(thread.threadId);

        if (!updated) {
          throw new Error(`Narrative thread not found: ${thread.threadId}`);
        }

        return updated;
      }

      const definition = threadDefinition(thread.kind);

      if (definition) {
        assertRoleRefKind('subject', `thread kind "${thread.kind}"`, definition.subjectKinds, subject);
        assertRoleRefKind('target', `thread kind "${thread.kind}"`, definition.targetKinds, target);
      }

      const id = randomUUID();
      input.threads.create({
        id,
        campaignId: input.campaignId,
        kind: thread.kind,
        title: thread.title,
        subjectRefKind: subject?.kind ?? null,
        subjectRefId: subject?.id ?? null,
        targetRefKind: target?.kind ?? null,
        targetRefId: target?.id ?? null,
        summary: thread.summary,
        visibility: resolveVisibility(thread.visibility, definition),
        promotion: thread.promotion ?? 'none',
        status: thread.nextStatus ?? 'open'
      });

      const row = input.threads.get(id);

      if (!row) {
        throw new Error(`Narrative thread not found: ${id}`);
      }

      return row;
    },
    promoteNarrativeState(promotionInput: {
      stateType: NarrativeStateType;
      stateId: string;
      promotion: NarrativePromotion;
    }) {
      getStateRecord(promotionInput.stateType, promotionInput.stateId);

      const updated = updatePromotion(
        promotionInput.stateType,
        promotionInput.stateId,
        promotionInput.promotion
      );

      if (!updated) {
        throw new Error(
          `Narrative ${promotionInput.stateType} not found: ${promotionInput.stateId}`
        );
      }

      return updated;
    },
    resolveNarrativeState(resolveInput: {
      stateType: NarrativeStateType;
      stateId: string;
      terminalStatus: NarrativeTerminalStatus;
      reasonCode: string;
      replacementStateId?: string;
    }) {
      assertReasonCode(resolveInput.reasonCode);
      assertTerminalStatusAllowed(resolveInput.stateType, resolveInput.terminalStatus);

      const row = getStateRecord(resolveInput.stateType, resolveInput.stateId);
      const fromStatus = row.status;

      if (
        resolveInput.replacementStateId &&
        !getAnyStateRecord(resolveInput.replacementStateId)
      ) {
        throw new Error(
          `Replacement narrative state not found: ${resolveInput.replacementStateId}`
        );
      }

      if (resolveInput.stateType === 'relationship') {
        input.relationships.updateStatus(
          resolveInput.stateId,
          resolveInput.terminalStatus as 'retired' | 'superseded'
        );
      } else if (resolveInput.stateType === 'consequence') {
        input.consequences.updateStatus(
          resolveInput.stateId,
          resolveInput.terminalStatus as 'resolved' | 'superseded' | 'retired'
        );
      } else {
        input.threads.updateStatus(
          resolveInput.stateId,
          resolveInput.terminalStatus as 'resolved' | 'closed' | 'superseded'
        );
      }

      const updatedRow = getStateRecord(resolveInput.stateType, resolveInput.stateId);

      return {
        stateType: resolveInput.stateType,
        stateId: resolveInput.stateId,
        fromStatus,
        toStatus: resolveInput.terminalStatus,
        reasonCode: resolveInput.reasonCode,
        row: updatedRow,
        ...(resolveInput.replacementStateId
          ? { replacementStateId: resolveInput.replacementStateId }
          : {})
      };
    },
    listNarrativeState() {
      return {
        relationships: input.relationships.listByCampaign(input.campaignId),
        consequences: input.consequences.listByCampaign(input.campaignId),
        threads: input.threads.listByCampaign(input.campaignId)
      };
    }
  };
}
