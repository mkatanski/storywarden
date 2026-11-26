export const narrativeToolOutputs = {
  register_narrative_ref: {
    campaignId: 'campaign-1',
    refKind: 'npc',
    refId: 'seer',
    displayName: 'The Seer',
    status: 'active',
    metadataJson: '{"title":"oracle"}',
    createdAt: '2026-04-19T10:00:00.000Z',
    updatedAt: '2026-04-19T10:00:00.000Z'
  },
  upsert_relationship_state: {
    id: 'rel-1',
    campaignId: 'campaign-1',
    kind: 'trust',
    sourceRefKind: 'npc',
    sourceRefId: 'seer',
    targetRefKind: 'npc',
    targetRefId: 'oracle',
    summary: 'The seer trusts the oracle.',
    visibility: 'public',
    promotion: 'none',
    status: 'active',
    strengthValue: null,
    rankKey: null,
    createdAt: '2026-04-19T10:00:00.000Z',
    updatedAt: '2026-04-19T10:00:00.000Z'
  },
  record_narrative_consequence: {
    id: 'con-1',
    campaignId: 'campaign-1',
    kind: 'favor_owed',
    subjectRefKind: 'npc',
    subjectRefId: 'seer',
    targetRefKind: 'campaign',
    targetRefId: 'campaign-1',
    scope: 'campaign',
    summary: 'The seer owes the campaign a favor.',
    detailJson: '{"clue":"smoke in the water"}',
    visibility: 'owner_audit',
    promotion: 'none',
    status: 'active',
    createdAt: '2026-04-19T10:00:00.000Z',
    updatedAt: '2026-04-19T10:00:00.000Z'
  },
  advance_narrative_thread: {
    id: 'thr-1',
    campaignId: 'campaign-1',
    kind: 'unresolved_debt',
    title: "Resolve the seer's debt",
    subjectRefKind: 'npc',
    subjectRefId: 'seer',
    targetRefKind: 'location',
    targetRefId: 'sanctum',
    summary: "The party prepares to settle the seer's debt.",
    visibility: 'public',
    promotion: 'none',
    status: 'open',
    createdAt: '2026-04-19T10:00:00.000Z',
    updatedAt: '2026-04-19T10:00:00.000Z'
  },
  promote_narrative_state: {
    id: 'rel-1',
    campaignId: 'campaign-1',
    kind: 'trust',
    sourceRefKind: 'npc',
    sourceRefId: 'seer',
    targetRefKind: 'npc',
    targetRefId: 'oracle',
    summary: 'The seer trusts the oracle.',
    visibility: 'public',
    promotion: 'mechanical_candidate',
    status: 'active',
    strengthValue: null,
    rankKey: null,
    createdAt: '2026-04-19T10:00:00.000Z',
    updatedAt: '2026-04-19T10:00:00.000Z'
  },
  resolve_narrative_state: {
    stateType: 'consequence',
    stateId: 'con-1',
    fromStatus: 'active',
    toStatus: 'resolved',
    reasonCode: 'investigated',
    row: {
      id: 'con-1',
      campaignId: 'campaign-1',
      kind: 'favor_owed',
      subjectRefKind: 'npc',
      subjectRefId: 'seer',
      targetRefKind: 'campaign',
      targetRefId: 'campaign-1',
      scope: 'campaign',
      summary: 'The seer owes the campaign a favor.',
      detailJson: '{"clue":"smoke in the water"}',
      visibility: 'owner_audit',
      promotion: 'none',
      status: 'resolved',
      createdAt: '2026-04-19T10:00:00.000Z',
      updatedAt: '2026-04-19T10:00:00.000Z'
    }
  },
  list_narrative_state: {
    relationships: [
      {
        id: 'rel-1',
        campaignId: 'campaign-1',
        kind: 'trust',
        sourceRefKind: 'npc',
        sourceRefId: 'seer',
        targetRefKind: 'npc',
        targetRefId: 'oracle',
        summary: 'The seer trusts the oracle.',
        visibility: 'public',
        promotion: 'none',
        status: 'active',
        strengthValue: null,
        rankKey: null,
        createdAt: '2026-04-19T10:00:00.000Z',
        updatedAt: '2026-04-19T10:00:00.000Z'
      }
    ],
    consequences: [
      {
        id: 'con-1',
        campaignId: 'campaign-1',
        kind: 'favor_owed',
        subjectRefKind: 'npc',
        subjectRefId: 'seer',
        targetRefKind: 'campaign',
        targetRefId: 'campaign-1',
        scope: 'campaign',
        summary: 'The seer owes the campaign a favor.',
        detailJson: '{"clue":"smoke in the water"}',
        visibility: 'owner_audit',
        promotion: 'none',
        status: 'active',
        createdAt: '2026-04-19T10:00:00.000Z',
        updatedAt: '2026-04-19T10:00:00.000Z'
      }
    ],
    threads: [
      {
        id: 'thr-1',
        campaignId: 'campaign-1',
        kind: 'unresolved_debt',
        title: "Resolve the seer's debt",
        subjectRefKind: 'npc',
        subjectRefId: 'seer',
        targetRefKind: 'location',
        targetRefId: 'sanctum',
        summary: "The party prepares to settle the seer's debt.",
        visibility: 'public',
        promotion: 'none',
        status: 'open',
        createdAt: '2026-04-19T10:00:00.000Z',
        updatedAt: '2026-04-19T10:00:00.000Z'
      }
    ]
  },
  record_narrative_influence: {
    explanationRef: 'exp-1',
    eventId: 9001,
    turnId: 'turn-1',
    policyVersionId: 1,
    stateIds: ['rel-1', 'con-1'],
    visibility: 'owner_audit',
    decisionKind: 'narrative_influence',
    summary: 'The omen redirects the party.',
    outcomeEventId: 9001,
    createdAt: '2026-04-19T10:00:00.000Z'
  }
} as const;

/** Narrative outputs are full rows; `promote_narrative_state` wraps its row (spec IBC 1). */
export const narrativeFixtureOutputs: ReadonlyMap<string, Record<string, unknown>> = new Map<
  string,
  Record<string, unknown>
>([
  ...Object.entries(narrativeToolOutputs),
  ['promote_narrative_state', { row: narrativeToolOutputs.upsert_relationship_state }]
]);
