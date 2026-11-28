import { afterEach, describe, it } from 'vitest';
import type { CampaignContext, SessionContext } from '@storywarden/shared/domain';
import { expect } from '@storywarden/shared/testing';
import type { NarrativeDefinitionsDocument } from '../../domain/narrative.types';
import type {
  NarrativeConsequenceInput,
  NarrativeThreadInput,
  PromoteNarrativeStateInput,
  RegisterNarrativeRefInput,
  RelationshipStateInput,
  ResolveNarrativeStateInput
} from '../../domain/narrative-state.types';
import { closeNarrative, openNarrative } from '../../testing/narrative-fixture';
import { ListNarrativeStateQuery } from '../queries/list-narrative-state.query';
import { AdvanceNarrativeThreadCommand } from './advance-narrative-thread.command';
import { PromoteNarrativeStateCommand } from './promote-narrative-state.command';
import { RecordNarrativeConsequenceCommand } from './record-narrative-consequence.command';
import { RegisterNarrativeRefCommand } from './register-narrative-ref.command';
import { ResolveNarrativeStateCommand } from './resolve-narrative-state.command';
import { UpsertRelationshipStateCommand } from './upsert-relationship-state.command';

function createNarrativeDefinitions(): NarrativeDefinitionsDocument {
  return {
    relationshipKinds: [
      {
        id: 'trust',
        sourceKinds: ['character'],
        targetKinds: ['npc'],
        directional: true,
        valueMode: 'integer',
        defaultVisibility: 'public'
      }
    ],
    consequenceKinds: [
      {
        id: 'favor_owed',
        subjectKinds: ['character'],
        targetKinds: ['campaign', 'npc'],
        scopes: ['campaign'],
        detailSchema: 'favor_owed',
        defaultVisibility: 'owner_audit',
        allowedVisibilityOverrides: ['reveal_later']
      }
    ],
    detailSchemas: {
      favor_owed: {
        type: 'object',
        required: ['debt'],
        additionalProperties: false,
        properties: {
          debt: {
            type: 'string',
            minLength: 1
          }
        }
      }
    },
    threadKinds: [
      {
        id: 'unresolved_debt',
        subjectKinds: ['campaign'],
        targetKinds: ['location'],
        defaultVisibility: 'public',
        allowVisibilityOverride: true
      }
    ]
  };
}

/**
 * The narrative commands of a session of the `Ashfall` campaign, pinned to a module with
 * `definitions`, as the old `NarrativeStateService` offered them: each method takes the campaign
 * and dispatches its command or query on the bus. A second campaign, `Duskhollow`, has the
 * character `pc_2`; `Ashfall` has `pc_1`.
 */
async function createServiceHarness(
  definitions: NarrativeDefinitionsDocument = createNarrativeDefinitions()
) {
  const fixture = await openNarrative(definitions);
  const { campaign, campaignId, campaigns, characters, commandBus, queryBus, sessionId } = fixture;
  const otherCampaignId = campaigns.create({
    name: 'Duskhollow',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0'
  });

  characters.upsert({
    id: 'pc_1',
    campaignId,
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: {
      identity: { name: 'Nim' }
    },
    derivedCache: {}
  });
  characters.upsert({
    id: 'pc_2',
    campaignId: otherCampaignId,
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: {
      identity: { name: 'Vey' }
    },
    derivedCache: {}
  });

  const sessionOf = (context: CampaignContext): SessionContext => ({ ...context, sessionId });
  const service = {
    registerNarrativeRef: (context: CampaignContext, input: RegisterNarrativeRefInput) =>
      commandBus.execute(new RegisterNarrativeRefCommand(sessionOf(context), input)),
    upsertRelationshipState: (context: CampaignContext, input: RelationshipStateInput) =>
      commandBus.execute(new UpsertRelationshipStateCommand(sessionOf(context), input)),
    recordNarrativeConsequence: (context: CampaignContext, input: NarrativeConsequenceInput) =>
      commandBus.execute(new RecordNarrativeConsequenceCommand(sessionOf(context), input)),
    advanceNarrativeThread: (context: CampaignContext, input: NarrativeThreadInput) =>
      commandBus.execute(new AdvanceNarrativeThreadCommand(sessionOf(context), input)),
    promoteNarrativeState: (context: CampaignContext, input: PromoteNarrativeStateInput) =>
      commandBus.execute(new PromoteNarrativeStateCommand(sessionOf(context), input)),
    resolveNarrativeState: (context: CampaignContext, input: ResolveNarrativeStateInput) =>
      commandBus.execute(new ResolveNarrativeStateCommand(sessionOf(context), input)),
    listNarrativeState: (context: CampaignContext) =>
      queryBus.execute(new ListNarrativeStateQuery(context))
  };

  return {
    campaign,
    campaignId,
    otherCampaignId,
    refs: fixture.narrativeRefs,
    relationships: fixture.relationships,
    consequences: fixture.consequences,
    threads: fixture.threads,
    service
  };
}

afterEach(closeNarrative);

describe('narrative state commands', () => {
  it('registers campaign-local narrative refs with active status and metadata json', async () => {
    const { campaign, campaignId, refs, service } = await createServiceHarness();

    const row = await service.registerNarrativeRef(campaign, {
      refKind: 'npc',
      refId: 'warden_elsa',
      displayName: 'Warden Elsa',
      metadata: { role: 'quartermaster' }
    });

    expect(row).toEqual(
      expect.objectContaining({
        campaignId,
        refKind: 'npc',
        refId: 'warden_elsa',
        displayName: 'Warden Elsa',
        status: 'active'
      })
    );
    expect(JSON.parse(row.metadataJson)).toEqual({ role: 'quartermaster' });
    expect(refs.get(campaignId, 'npc', 'warden_elsa')).toEqual(
      expect.objectContaining({
        refKind: 'npc',
        refId: 'warden_elsa',
        status: 'active'
      })
    );
  });

  it('upserts relationships with declared kinds, resolved refs, and canonical ids while keeping promotion explicit', async () => {
    const { campaign, service, relationships } = await createServiceHarness();

    await service.registerNarrativeRef(campaign, {
      refKind: 'npc',
      refId: 'warden_elsa',
      displayName: 'Warden Elsa'
    });

    const first = await service.upsertRelationshipState(campaign, {
      kind: 'trust',
      source: { kind: 'character', id: 'pc_1' },
      target: { kind: 'npc', id: 'warden_elsa' },
      summary: 'Nim trusts Elsa after the rescue.',
      strengthValue: 2
    });

    expect(first).toEqual(
      expect.objectContaining({
        kind: 'trust',
        sourceRefKind: 'character',
        sourceRefId: 'pc_1',
        targetRefKind: 'npc',
        targetRefId: 'warden_elsa',
        visibility: 'public',
        promotion: 'none',
        status: 'active',
        strengthValue: 2
      })
    );

    const promoted = await service.promoteNarrativeState(campaign, {
      stateType: 'relationship',
      stateId: first.id,
      promotion: 'gm_context'
    });

    expect(promoted).toEqual(
      expect.objectContaining({
        id: first.id,
        promotion: 'gm_context'
      })
    );

    // Promotion changes only by promotion: an upsert that asks for another one is rejected, as a
    // thread advance is.
    await expect(
      service.upsertRelationshipState(campaign, {
        kind: 'trust',
        source: { kind: 'character', id: 'pc_1' },
        target: { kind: 'npc', id: 'warden_elsa' },
        summary: 'Nim now trusts Elsa with the watchtower keys.',
        promotion: 'none'
      })
    ).rejects.toThrow(`Cannot change relationship promotion for ${first.id}`);

    const second = await service.upsertRelationshipState(campaign, {
      kind: 'trust',
      source: { kind: 'character', id: 'pc_1' },
      target: { kind: 'npc', id: 'warden_elsa' },
      summary: 'Nim now trusts Elsa with the watchtower keys.',
      promotion: 'gm_context'
    });

    expect(second).toEqual(
      expect.objectContaining({
        id: first.id,
        summary: 'Nim now trusts Elsa with the watchtower keys.',
        promotion: 'gm_context'
      })
    );
    expect(relationships.listByCampaign(first.campaignId)).toHaveLength(1);
  });

  it('rejects unresolved refs, invalid role kinds, and undeclared relationship kinds before commit', async () => {
    const { campaign, campaignId, relationships, service } = await createServiceHarness();

    await service.registerNarrativeRef(campaign, {
      refKind: 'location',
      refId: 'broken_watchtower',
      displayName: 'Broken Watchtower'
    });

    await expect(
      service.upsertRelationshipState(campaign, {
        kind: 'trust',
        source: { kind: 'character', id: 'pc_1' },
        target: { kind: 'npc', id: 'missing_npc' },
        summary: 'This should fail before persistence.'
      })
    ).rejects.toThrow('Narrative ref not found: npc:missing_npc');

    await expect(
      service.upsertRelationshipState(campaign, {
        kind: 'trust',
        source: { kind: 'character', id: 'pc_1' },
        target: { kind: 'location', id: 'broken_watchtower' },
        summary: 'Locations are not a valid trust target in this module.'
      })
    ).rejects.toThrow(/target ref kind .*trust/i);

    await expect(
      service.upsertRelationshipState(campaign, {
        kind: 'rivalry',
        source: { kind: 'character', id: 'pc_1' },
        target: { kind: 'location', id: 'broken_watchtower' },
        summary: 'Undeclared kinds must not be accepted.'
      })
    ).rejects.toThrow(/unknown relationship kind/i);

    expect(relationships.listByCampaign(campaignId)).toEqual([]);
  });

  it('records consequences as append-only rows and enforces restricted visibility overrides', async () => {
    const { campaign, campaignId, consequences, service } = await createServiceHarness();

    await service.registerNarrativeRef(campaign, {
      refKind: 'npc',
      refId: 'warden_elsa',
      displayName: 'Warden Elsa'
    });

    const first = await service.recordNarrativeConsequence(campaign, {
      kind: 'favor_owed',
      subject: { kind: 'character', id: 'pc_1' },
      target: { kind: 'npc', id: 'warden_elsa' },
      scope: 'campaign',
      summary: 'Nim owes Elsa a favor.',
      detail: { debt: 'safe passage' }
    });

    const second = await service.recordNarrativeConsequence(campaign, {
      kind: 'favor_owed',
      subject: { kind: 'character', id: 'pc_1' },
      target: { kind: 'campaign', id: campaignId },
      scope: 'campaign',
      summary: 'The whole campaign now owes the wardens a response.',
      detail: { debt: 'tower repairs' },
      visibility: 'reveal_later'
    });

    expect(first.id).not.toBe(second.id);
    expect(first).toEqual(
      expect.objectContaining({
        visibility: 'owner_audit',
        promotion: 'none',
        status: 'active'
      })
    );
    expect(second).toEqual(
      expect.objectContaining({
        visibility: 'reveal_later'
      })
    );
    expect(consequences.listByCampaign(campaignId)).toHaveLength(2);

    await expect(
      service.recordNarrativeConsequence(campaign, {
        kind: 'favor_owed',
        subject: { kind: 'character', id: 'pc_1' },
        scope: 'campaign',
        summary: 'This override is not allowed.',
        detail: { debt: 'untracked' },
        visibility: 'gm_hidden'
      })
    ).rejects.toThrow(/invalid visibility override/i);
  });

  it('treats non-directional relationships as one durable edge regardless of input order', async () => {
    const { campaign, campaignId, relationships, service } = await createServiceHarness({
      relationshipKinds: [
        {
          id: 'bond',
          sourceKinds: ['npc'],
          targetKinds: ['npc'],
          directional: false,
          valueMode: 'none',
          defaultVisibility: 'public'
        }
      ],
      consequenceKinds: [],
      detailSchemas: {},
      threadKinds: []
    });

    await service.registerNarrativeRef(campaign, {
      refKind: 'npc',
      refId: 'seer',
      displayName: 'The Seer'
    });
    await service.registerNarrativeRef(campaign, {
      refKind: 'npc',
      refId: 'oracle',
      displayName: 'The Oracle'
    });

    const first = await service.upsertRelationshipState(campaign, {
      kind: 'bond',
      source: { kind: 'npc', id: 'seer' },
      target: { kind: 'npc', id: 'oracle' },
      summary: 'The seer and oracle share a long-standing bond.'
    });

    const reversed = await service.upsertRelationshipState(campaign, {
      kind: 'bond',
      source: { kind: 'npc', id: 'oracle' },
      target: { kind: 'npc', id: 'seer' },
      summary: 'The oracle and seer still share that bond.'
    });

    expect(reversed).toEqual(
      expect.objectContaining({
        id: first.id,
        summary: 'The oracle and seer still share that bond.'
      })
    );
    expect(relationships.listByCampaign(campaignId)).toHaveLength(1);
  });

  it('enforces relationship value modes before persisting writes', async () => {
    const { campaign, campaignId, relationships, service } = await createServiceHarness({
      relationshipKinds: [
        {
          id: 'trust',
          sourceKinds: ['character'],
          targetKinds: ['npc'],
          directional: true,
          valueMode: 'integer',
          defaultVisibility: 'public'
        },
        {
          id: 'standing',
          sourceKinds: ['character'],
          targetKinds: ['npc'],
          directional: true,
          valueMode: 'rank',
          defaultVisibility: 'public'
        },
        {
          id: 'bond',
          sourceKinds: ['character'],
          targetKinds: ['npc'],
          directional: true,
          valueMode: 'none',
          defaultVisibility: 'public'
        }
      ],
      consequenceKinds: [],
      detailSchemas: {},
      threadKinds: []
    });

    await service.registerNarrativeRef(campaign, {
      refKind: 'npc',
      refId: 'warden_elsa',
      displayName: 'Warden Elsa'
    });

    await expect(
      service.upsertRelationshipState(campaign, {
        kind: 'trust',
        source: { kind: 'character', id: 'pc_1' },
        target: { kind: 'npc', id: 'warden_elsa' },
        summary: 'Nim trusts Elsa.',
        rankKey: 'trusted'
      })
    ).rejects.toThrow(/does not allow rankKey/i);

    await expect(
      service.upsertRelationshipState(campaign, {
        kind: 'standing',
        source: { kind: 'character', id: 'pc_1' },
        target: { kind: 'npc', id: 'warden_elsa' },
        summary: 'Nim has standing with Elsa.',
        strengthValue: 2
      })
    ).rejects.toThrow(/does not allow strengthValue/i);

    await expect(
      service.upsertRelationshipState(campaign, {
        kind: 'bond',
        source: { kind: 'character', id: 'pc_1' },
        target: { kind: 'npc', id: 'warden_elsa' },
        summary: 'Nim and Elsa are bound by oath.',
        strengthValue: 1
      })
    ).rejects.toThrow(/does not allow numeric or ranked values/i);

    expect(relationships.listByCampaign(campaignId)).toEqual([]);
  });

  it('validates consequence detail against the declared module detail schema', async () => {
    const { campaign, campaignId, consequences, service } = await createServiceHarness();

    await service.registerNarrativeRef(campaign, {
      refKind: 'npc',
      refId: 'warden_elsa',
      displayName: 'Warden Elsa'
    });

    await expect(
      service.recordNarrativeConsequence(campaign, {
        kind: 'favor_owed',
        subject: { kind: 'character', id: 'pc_1' },
        target: { kind: 'campaign', id: campaignId },
        scope: 'campaign',
        summary: 'Missing the required debt field.',
        detail: {}
      })
    ).rejects.toThrow(/detail validation failed/i);

    await expect(
      service.recordNarrativeConsequence(campaign, {
        kind: 'favor_owed',
        subject: { kind: 'character', id: 'pc_1' },
        target: { kind: 'npc', id: 'warden_elsa' },
        scope: 'campaign',
        summary: 'Contains unsupported detail fields.',
        detail: {
          debt: 'tower repairs',
          clue: 'smoke in the water'
        }
      })
    ).rejects.toThrow(/detail validation failed/i);

    expect(consequences.listByCampaign(campaignId)).toEqual([]);
  });

  it('creates threads without ids and advances them by explicit threadId without implicit promotion changes', async () => {
    const { campaign, campaignId, service, threads } = await createServiceHarness();

    await service.registerNarrativeRef(campaign, {
      refKind: 'location',
      refId: 'broken_watchtower',
      displayName: 'Broken Watchtower'
    });

    const created = await service.advanceNarrativeThread(campaign, {
      kind: 'unresolved_debt',
      title: 'Debt to the watchtower',
      subject: { kind: 'campaign', id: campaignId },
      target: { kind: 'location', id: 'broken_watchtower' },
      summary: 'Nim promised to return with timber.'
    });

    const promoted = await service.promoteNarrativeState(campaign, {
      stateType: 'thread',
      stateId: created.id,
      promotion: 'mechanical_candidate'
    });

    expect(promoted).toEqual(
      expect.objectContaining({
        id: created.id,
        promotion: 'mechanical_candidate'
      })
    );

    const advanced = await service.advanceNarrativeThread(campaign, {
      threadId: created.id,
      kind: 'unresolved_debt',
      title: 'Debt to the tower wardens',
      subject: { kind: 'campaign', id: campaignId },
      target: { kind: 'location', id: 'broken_watchtower' },
      summary: 'Nim still owes timber and labor.',
      nextStatus: 'advanced'
    });

    expect(advanced).toEqual(
      expect.objectContaining({
        id: created.id,
        title: 'Debt to the tower wardens',
        summary: 'Nim still owes timber and labor.',
        status: 'advanced',
        promotion: 'mechanical_candidate'
      })
    );
    expect(threads.listByCampaign(campaignId)).toHaveLength(1);
  });

  it('rejects thread update attempts that change stored identity or supplied immutable fields', async () => {
    const { campaign, campaignId, service } = await createServiceHarness();

    await service.registerNarrativeRef(campaign, {
      refKind: 'location',
      refId: 'broken_watchtower',
      displayName: 'Broken Watchtower'
    });
    await service.registerNarrativeRef(campaign, {
      refKind: 'location',
      refId: 'old_quarry',
      displayName: 'Old Quarry'
    });

    const thread = await service.advanceNarrativeThread(campaign, {
      kind: 'unresolved_debt',
      title: 'Debt to the watchtower',
      subject: { kind: 'campaign', id: campaignId },
      target: { kind: 'location', id: 'broken_watchtower' },
      summary: 'The wardens expect repayment.'
    });

    await expect(
      service.advanceNarrativeThread(campaign, {
        threadId: thread.id,
        kind: 'other_kind',
        title: 'Debt to the watchtower',
        subject: { kind: 'campaign', id: campaignId },
        target: { kind: 'location', id: 'broken_watchtower' },
        summary: 'This should be rejected.'
      })
    ).rejects.toThrow(/cannot change thread kind/i);

    await expect(
      service.advanceNarrativeThread(campaign, {
        threadId: thread.id,
        kind: 'unresolved_debt',
        title: 'Debt to the watchtower',
        subject: { kind: 'campaign', id: campaignId },
        target: { kind: 'location', id: 'broken_watchtower' },
        summary: 'This should be rejected.',
        visibility: 'gm_hidden'
      })
    ).rejects.toThrow(/cannot change thread visibility/i);

    await expect(
      service.advanceNarrativeThread(campaign, {
        threadId: thread.id,
        kind: 'unresolved_debt',
        title: 'Debt to the watchtower',
        subject: { kind: 'campaign', id: campaignId },
        target: { kind: 'location', id: 'old_quarry' },
        summary: 'This should be rejected.'
      })
    ).rejects.toThrow(/cannot change thread target/i);

    await service.promoteNarrativeState(campaign, {
      stateType: 'thread',
      stateId: thread.id,
      promotion: 'gm_context'
    });

    await expect(
      service.advanceNarrativeThread(campaign, {
        threadId: thread.id,
        kind: 'unresolved_debt',
        title: 'Debt to the watchtower',
        subject: { kind: 'campaign', id: campaignId },
        target: { kind: 'location', id: 'broken_watchtower' },
        summary: 'This should be rejected.',
        promotion: 'none'
      })
    ).rejects.toThrow(/cannot change thread promotion/i);
  });

  it('requires explicit terminal resolution inputs and enforces per-record-type transitions', async () => {
    const { campaign, campaignId, consequences, relationships, service, threads } =
      await createServiceHarness();

    await service.registerNarrativeRef(campaign, {
      refKind: 'npc',
      refId: 'warden_elsa',
      displayName: 'Warden Elsa'
    });
    await service.registerNarrativeRef(campaign, {
      refKind: 'location',
      refId: 'broken_watchtower',
      displayName: 'Broken Watchtower'
    });

    const relationship = await service.upsertRelationshipState(campaign, {
      kind: 'trust',
      source: { kind: 'character', id: 'pc_1' },
      target: { kind: 'npc', id: 'warden_elsa' },
      summary: 'Nim trusts Elsa.'
    });
    const consequence = await service.recordNarrativeConsequence(campaign, {
      kind: 'favor_owed',
      subject: { kind: 'character', id: 'pc_1' },
      target: { kind: 'campaign', id: campaignId },
      scope: 'campaign',
      summary: 'A debt remains outstanding.',
      detail: { debt: 'tower repairs' }
    });
    const thread = await service.advanceNarrativeThread(campaign, {
      kind: 'unresolved_debt',
      title: 'Debt to the watchtower',
      subject: { kind: 'campaign', id: campaignId },
      target: { kind: 'location', id: 'broken_watchtower' },
      summary: 'The work is not yet complete.'
    });

    await expect(
      service.resolveNarrativeState(campaign, {
        stateType: 'thread',
        stateId: thread.id,
        terminalStatus: 'retired',
        reasonCode: 'invalid_for_threads'
      })
    ).rejects.toThrow(/invalid terminal transition for thread/i);

    await expect(
      service.resolveNarrativeState(campaign, {
        stateType: 'relationship',
        stateId: relationship.id,
        terminalStatus: 'retired',
        reasonCode: ''
      })
    ).rejects.toThrow(/reasonCode/i);

    await expect(
      service.resolveNarrativeState(campaign, {
        stateType: 'consequence',
        stateId: consequence.id,
        terminalStatus: 'resolved',
        reasonCode: 'bad_replacement',
        replacementStateId: 'missing_state'
      })
    ).rejects.toThrow(/replacement narrative state not found/i);

    const resolved = await service.resolveNarrativeState(campaign, {
      stateType: 'consequence',
      stateId: consequence.id,
      terminalStatus: 'resolved',
      reasonCode: 'paid_back',
      replacementStateId: relationship.id
    });

    expect(resolved).toEqual(
      expect.objectContaining({
        stateType: 'consequence',
        stateId: consequence.id,
        fromStatus: 'active',
        toStatus: 'resolved',
        reasonCode: 'paid_back',
        replacementStateId: relationship.id,
        row: expect.objectContaining({
          id: consequence.id,
          campaignId,
          status: 'resolved',
          visibility: 'owner_audit',
          promotion: 'none'
        })
      })
    );
    expect(consequences.get(consequence.id)).toEqual(
      expect.objectContaining({
        status: 'resolved'
      })
    );
    expect(relationships.get(relationship.id)).toEqual(
      expect.objectContaining({
        status: 'active'
      })
    );
    expect(threads.get(thread.id)).toEqual(
      expect.objectContaining({
        status: 'open'
      })
    );
  });

  it('lists narrative state by category for the active campaign', async () => {
    const { campaign, campaignId, service } = await createServiceHarness();

    await service.registerNarrativeRef(campaign, {
      refKind: 'npc',
      refId: 'warden_elsa',
      displayName: 'Warden Elsa'
    });
    await service.registerNarrativeRef(campaign, {
      refKind: 'location',
      refId: 'broken_watchtower',
      displayName: 'Broken Watchtower'
    });

    const relationship = await service.upsertRelationshipState(campaign, {
      kind: 'trust',
      source: { kind: 'character', id: 'pc_1' },
      target: { kind: 'npc', id: 'warden_elsa' },
      summary: 'Nim trusts Elsa.'
    });
    const consequence = await service.recordNarrativeConsequence(campaign, {
      kind: 'favor_owed',
      subject: { kind: 'character', id: 'pc_1' },
      target: { kind: 'campaign', id: campaignId },
      scope: 'campaign',
      summary: 'A debt remains outstanding.',
      detail: { debt: 'tower repairs' }
    });
    const thread = await service.advanceNarrativeThread(campaign, {
      kind: 'unresolved_debt',
      title: 'Debt to the watchtower',
      subject: { kind: 'campaign', id: campaignId },
      target: { kind: 'location', id: 'broken_watchtower' },
      summary: 'The work is not yet complete.'
    });

    await expect(service.listNarrativeState(campaign)).resolves.toEqual({
      relationships: [
        expect.objectContaining({
          id: relationship.id
        })
      ],
      consequences: [
        expect.objectContaining({
          id: consequence.id
        })
      ],
      threads: [
        expect.objectContaining({
          id: thread.id
        })
      ]
    });
  });
});
