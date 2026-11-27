import type { Visibility } from '#shared/visibility.js';
import type {
  NarrativeConsequenceRepository,
  NarrativeConsequenceRow
} from './narrative-consequence-repository.js';
import type {
  NarrativeThreadRepository,
  NarrativeThreadRow
} from './narrative-thread-repository.js';
import type {
  NarrativePromotion,
  RelationshipStateRepository,
  RelationshipStateRow
} from './relationship-state-repository.js';

type PromotedNarrativePromotion = Exclude<NarrativePromotion, 'none'>;
type RelevantRefInput = {
  partyCharacterIds: string[];
  npcIds: string[];
  locationId: string | null;
};

export type NarrativeRelationshipContextRecord = Pick<
  RelationshipStateRow,
  | 'id'
  | 'kind'
  | 'sourceRefKind'
  | 'sourceRefId'
  | 'targetRefKind'
  | 'targetRefId'
  | 'summary'
  | 'visibility'
  | 'promotion'
  | 'status'
  | 'strengthValue'
  | 'rankKey'
>;

export type NarrativeConsequenceContextRecord = Omit<
  Pick<
    NarrativeConsequenceRow,
    | 'id'
    | 'kind'
    | 'subjectRefKind'
    | 'subjectRefId'
    | 'targetRefKind'
    | 'targetRefId'
    | 'scope'
    | 'summary'
    | 'visibility'
    | 'promotion'
    | 'status'
  >,
  never
> & {
  detail: unknown;
};

export type NarrativeThreadContextRecord = Pick<
  NarrativeThreadRow,
  | 'id'
  | 'kind'
  | 'title'
  | 'subjectRefKind'
  | 'subjectRefId'
  | 'targetRefKind'
  | 'targetRefId'
  | 'summary'
  | 'visibility'
  | 'promotion'
  | 'status'
>;

export type PromotedNarrativeContextRecord = {
  stateId: string;
  stateType: 'relationship' | 'consequence' | 'thread';
  kind: string;
  summary: string;
  visibility: Visibility;
  promotion: PromotedNarrativePromotion;
};

export type NarrativeContextPacket = {
  relationships: NarrativeRelationshipContextRecord[];
  consequences: NarrativeConsequenceContextRecord[];
  threads: NarrativeThreadContextRecord[];
  promotedContext: PromotedNarrativeContextRecord[];
};

export type BuildNarrativeContextInput = {
  sceneRefIds: { npcIds: string[]; locationId: string | null };
  partyCharacterIds: string[];
  perCategoryLimit: number;
};

export type NarrativeContextServiceDeps = {
  campaignId: string;
  relationships: Pick<RelationshipStateRepository, 'listByCampaign'>;
  consequences: Pick<NarrativeConsequenceRepository, 'listByCampaign'>;
  threads: Pick<NarrativeThreadRepository, 'listByCampaign'>;
};

function buildRelevantRefSet(input: RelevantRefInput) {
  return new Set([
    ...input.partyCharacterIds.map((id) => `character:${id}`),
    ...input.npcIds.map((id) => `npc:${id}`),
    ...(input.locationId ? [`location:${input.locationId}`] : [])
  ]);
}

function hasRelevantRef(refs: Set<string>, refKind?: string | null, refId?: string | null) {
  return !!refKind && !!refId && refs.has(`${refKind}:${refId}`);
}

function isCampaignRef(campaignId: string, refKind?: string | null, refId?: string | null) {
  return refKind === 'campaign' && refId === campaignId;
}

function isPromoted(promotion: NarrativePromotion): promotion is PromotedNarrativePromotion {
  return promotion === 'gm_context' || promotion === 'mechanical_candidate';
}

function compareProjectedRows<
  TRow extends {
    id: string;
    promotion: NarrativePromotion;
    updatedAt: string;
  }
>(
  left: TRow,
  right: TRow,
  input: {
    isCampaignWidePromoted(row: TRow): boolean;
    isDirectlyRelevant(row: TRow): boolean;
  }
) {
  const rank = (row: TRow) => {
    if (input.isDirectlyRelevant(row) && isPromoted(row.promotion)) {
      return 0;
    }

    if (input.isDirectlyRelevant(row)) {
      return 1;
    }

    if (input.isCampaignWidePromoted(row)) {
      return 2;
    }

    return 3;
  };

  return (
    rank(left) - rank(right) ||
    right.updatedAt.localeCompare(left.updatedAt) ||
    left.id.localeCompare(right.id)
  );
}

function parseDetailJson(detailJson: string) {
  try {
    return JSON.parse(detailJson) as unknown;
  } catch {
    return null;
  }
}

function selectBoundedRows<
  TRow extends {
    id: string;
    promotion: NarrativePromotion;
    updatedAt: string;
  }
>(
  rows: TRow[],
  input: {
    limit: number;
    isCampaignWidePromoted(row: TRow): boolean;
    isDirectlyRelevant(row: TRow): boolean;
  }
) {
  if (input.limit <= 0) {
    return [];
  }

  const includedRows = rows
    .filter((row) => input.isDirectlyRelevant(row) || input.isCampaignWidePromoted(row))
    .sort((left, right) => compareProjectedRows(left, right, input));
  const directlyRelevantRows = includedRows.filter((row) => input.isDirectlyRelevant(row));
  const campaignWidePromotedRows = includedRows.filter(
    (row) => !input.isDirectlyRelevant(row) && input.isCampaignWidePromoted(row)
  );
  const selected: TRow[] = [];
  const seen = new Set<string>();

  const pushIfEligible = (row: TRow | undefined) => {
    if (!row || seen.has(row.id) || selected.length >= input.limit) {
      return;
    }

    selected.push(row);
    seen.add(row.id);
  };

  const preferredRelevantRows = [
    ...directlyRelevantRows.filter((row) => isPromoted(row.promotion)),
    ...directlyRelevantRows.filter((row) => !isPromoted(row.promotion))
  ];

  pushIfEligible(preferredRelevantRows[0]);

  if (campaignWidePromotedRows.length > 0 && selected.length < input.limit) {
    pushIfEligible(campaignWidePromotedRows[0]);
  }

  for (const row of includedRows) {
    pushIfEligible(row);
  }

  return selected.sort((left, right) => compareProjectedRows(left, right, input));
}

/**
 * Projects one campaign's narrative state into the GM context packet: per category, the active
 * rows that touch the scene or the party, plus campaign-wide promoted rows, up to a limit.
 */
export class NarrativeContextService {
  constructor(private readonly deps: NarrativeContextServiceDeps) {}

  buildNarrativeContext(inputArgs: BuildNarrativeContextInput): NarrativeContextPacket {
    const { campaignId } = this.deps;
    const relevantRefs = buildRelevantRefSet({
      partyCharacterIds: inputArgs.partyCharacterIds,
      npcIds: inputArgs.sceneRefIds.npcIds,
      locationId: inputArgs.sceneRefIds.locationId
    });
    const perCategoryLimit = Math.max(0, inputArgs.perCategoryLimit);
    const relationshipRows = this.deps.relationships
      .listByCampaign(campaignId)
      .filter((row) => row.status === 'active');
    const consequenceRows = this.deps.consequences
      .listByCampaign(campaignId)
      .filter((row) => row.status === 'active');
    const threadRows = this.deps.threads
      .listByCampaign(campaignId)
      .filter((row) => row.status === 'open' || row.status === 'advanced');

    const relationships = selectBoundedRows(relationshipRows, {
      limit: perCategoryLimit,
      isCampaignWidePromoted: (row) =>
        isPromoted(row.promotion) &&
        (isCampaignRef(campaignId, row.sourceRefKind, row.sourceRefId) ||
          isCampaignRef(campaignId, row.targetRefKind, row.targetRefId)),
      isDirectlyRelevant: (row) =>
        hasRelevantRef(relevantRefs, row.sourceRefKind, row.sourceRefId) ||
        hasRelevantRef(relevantRefs, row.targetRefKind, row.targetRefId)
    }).map((row) => ({
      id: row.id,
      kind: row.kind,
      sourceRefKind: row.sourceRefKind,
      sourceRefId: row.sourceRefId,
      targetRefKind: row.targetRefKind,
      targetRefId: row.targetRefId,
      summary: row.summary,
      visibility: row.visibility,
      promotion: row.promotion,
      status: row.status,
      strengthValue: row.strengthValue,
      rankKey: row.rankKey
    }));

    const consequences = selectBoundedRows(consequenceRows, {
      limit: perCategoryLimit,
      isCampaignWidePromoted: (row) =>
        isPromoted(row.promotion) &&
        (isCampaignRef(campaignId, row.subjectRefKind, row.subjectRefId) ||
          isCampaignRef(campaignId, row.targetRefKind, row.targetRefId)),
      isDirectlyRelevant: (row) =>
        hasRelevantRef(relevantRefs, row.subjectRefKind, row.subjectRefId) ||
        hasRelevantRef(relevantRefs, row.targetRefKind, row.targetRefId)
    }).map((row) => ({
      id: row.id,
      kind: row.kind,
      subjectRefKind: row.subjectRefKind,
      subjectRefId: row.subjectRefId,
      targetRefKind: row.targetRefKind,
      targetRefId: row.targetRefId,
      scope: row.scope,
      summary: row.summary,
      detail: parseDetailJson(row.detailJson),
      visibility: row.visibility,
      promotion: row.promotion,
      status: row.status
    }));

    const threads = selectBoundedRows(threadRows, {
      limit: perCategoryLimit,
      isCampaignWidePromoted: (row) =>
        isPromoted(row.promotion) &&
        (isCampaignRef(campaignId, row.subjectRefKind, row.subjectRefId) ||
          isCampaignRef(campaignId, row.targetRefKind, row.targetRefId)),
      isDirectlyRelevant: (row) =>
        hasRelevantRef(relevantRefs, row.subjectRefKind, row.subjectRefId) ||
        hasRelevantRef(relevantRefs, row.targetRefKind, row.targetRefId)
    }).map((row) => ({
      id: row.id,
      kind: row.kind,
      title: row.title,
      subjectRefKind: row.subjectRefKind,
      subjectRefId: row.subjectRefId,
      targetRefKind: row.targetRefKind,
      targetRefId: row.targetRefId,
      summary: row.summary,
      visibility: row.visibility,
      promotion: row.promotion,
      status: row.status
    }));

    const promotedContext: PromotedNarrativeContextRecord[] = [
      ...relationships.map((row) => ({ ...row, stateType: 'relationship' as const })),
      ...consequences.map((row) => ({ ...row, stateType: 'consequence' as const })),
      ...threads.map((row) => ({ ...row, stateType: 'thread' as const }))
    ].flatMap((row) => {
      if (!isPromoted(row.promotion)) {
        return [];
      }

      return [
        {
          stateId: row.id,
          stateType: row.stateType,
          kind: row.kind,
          summary: row.summary,
          visibility: row.visibility,
          promotion: row.promotion
        }
      ];
    });

    return {
      relationships,
      consequences,
      threads,
      promotedContext
    };
  }
}

/** Migration wrapper for SW-65: composition and tests still call it. Removed with the other `createX` wrappers. */
export function createNarrativeContextService(
  deps: NarrativeContextServiceDeps
): NarrativeContextService {
  return new NarrativeContextService(deps);
}
