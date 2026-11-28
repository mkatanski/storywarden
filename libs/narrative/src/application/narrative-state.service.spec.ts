import { describe, it } from 'vitest';
import type { CampaignContext } from '@storywarden/shared/domain';
import { expect } from '@storywarden/shared/testing';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { gameDatabaseOn, drizzleDatabaseOn } from '@storywarden/core/testing';
import { DrizzleCampaignRepository } from '@storywarden/campaigns/testing';
import { SqliteCharacterRepository } from '@storywarden/characters/testing';
import { DrizzleNarrativeConsequenceRepository } from '../infrastructure/persistence/drizzle-narrative-consequence.repository';
import { DrizzleNarrativeRefRepository } from '../infrastructure/persistence/drizzle-narrative-ref.repository';
import { DrizzleNarrativeThreadRepository } from '../infrastructure/persistence/drizzle-narrative-thread.repository';
import { DrizzleRelationshipStateRepository } from '../infrastructure/persistence/drizzle-relationship-state.repository';
import { NarrativeRefResolver } from './narrative-ref-resolver';
import { NarrativeStateService } from './narrative-state.service';
import type { NarrativeDefinitionsDocument } from '../domain/narrative.types';
import { StaticNarrativeSystemSource } from '../testing/narrative-systems';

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

function createServiceHarness(
  definitions: NarrativeDefinitionsDocument = createNarrativeDefinitions()
) {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const database = gameDatabaseOn(db);
  const drizzle = drizzleDatabaseOn(db);

  const campaigns = new DrizzleCampaignRepository(drizzle);
  const characters = new SqliteCharacterRepository(database);
  const refs = new DrizzleNarrativeRefRepository(drizzle);
  const relationships = new DrizzleRelationshipStateRepository(drizzle);
  const consequences = new DrizzleNarrativeConsequenceRepository(drizzle);
  const threads = new DrizzleNarrativeThreadRepository(drizzle);

  const campaignId = campaigns.create({
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0'
  });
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

  const service = new NarrativeStateService(
    refs,
    relationships,
    consequences,
    threads,
    new NarrativeRefResolver(campaigns, characters, refs),
    new StaticNarrativeSystemSource(definitions)
  );
  const campaign: CampaignContext = {
    campaignId,
    system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' }
  };

  return {
    campaign,
    campaignId,
    otherCampaignId,
    refs,
    relationships,
    consequences,
    threads,
    service
  };
}

describe('NarrativeStateService', () => {
  it('registers campaign-local narrative refs with active status and metadata json', () => {
    const { campaign, campaignId, refs, service } = createServiceHarness();

    const row = service.registerNarrativeRef(campaign, {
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

  it('upserts relationships with declared kinds, resolved refs, and canonical ids while keeping promotion explicit', () => {
    const { campaign, service, relationships } = createServiceHarness();

    service.registerNarrativeRef(campaign, {
      refKind: 'npc',
      refId: 'warden_elsa',
      displayName: 'Warden Elsa'
    });

    const first = service.upsertRelationshipState(campaign, {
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

    const promoted = service.promoteNarrativeState(campaign, {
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

    const second = service.upsertRelationshipState(campaign, {
      kind: 'trust',
      source: { kind: 'character', id: 'pc_1' },
      target: { kind: 'npc', id: 'warden_elsa' },
      summary: 'Nim now trusts Elsa with the watchtower keys.',
      promotion: 'none'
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

  it('rejects unresolved refs, invalid role kinds, and undeclared relationship kinds before commit', () => {
    const { campaign, campaignId, relationships, service } = createServiceHarness();

    service.registerNarrativeRef(campaign, {
      refKind: 'location',
      refId: 'broken_watchtower',
      displayName: 'Broken Watchtower'
    });

    expect(() =>
      service.upsertRelationshipState(campaign, {
        kind: 'trust',
        source: { kind: 'character', id: 'pc_1' },
        target: { kind: 'npc', id: 'missing_npc' },
        summary: 'This should fail before persistence.'
      })
    ).toThrow('Narrative ref not found: npc:missing_npc');

    expect(() =>
      service.upsertRelationshipState(campaign, {
        kind: 'trust',
        source: { kind: 'character', id: 'pc_1' },
        target: { kind: 'location', id: 'broken_watchtower' },
        summary: 'Locations are not a valid trust target in this module.'
      })
    ).toThrow(/target ref kind .*trust/i);

    expect(() =>
      service.upsertRelationshipState(campaign, {
        kind: 'rivalry',
        source: { kind: 'character', id: 'pc_1' },
        target: { kind: 'location', id: 'broken_watchtower' },
        summary: 'Undeclared kinds must not be accepted.'
      })
    ).toThrow(/unknown relationship kind/i);

    expect(relationships.listByCampaign(campaignId)).toEqual([]);
  });

  it('records consequences as append-only rows and enforces restricted visibility overrides', () => {
    const { campaign, campaignId, consequences, service } = createServiceHarness();

    service.registerNarrativeRef(campaign, {
      refKind: 'npc',
      refId: 'warden_elsa',
      displayName: 'Warden Elsa'
    });

    const first = service.recordNarrativeConsequence(campaign, {
      kind: 'favor_owed',
      subject: { kind: 'character', id: 'pc_1' },
      target: { kind: 'npc', id: 'warden_elsa' },
      scope: 'campaign',
      summary: 'Nim owes Elsa a favor.',
      detail: { debt: 'safe passage' }
    });

    const second = service.recordNarrativeConsequence(campaign, {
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

    expect(() =>
      service.recordNarrativeConsequence(campaign, {
        kind: 'favor_owed',
        subject: { kind: 'character', id: 'pc_1' },
        scope: 'campaign',
        summary: 'This override is not allowed.',
        detail: { debt: 'untracked' },
        visibility: 'gm_hidden'
      })
    ).toThrow(/invalid visibility override/i);
  });

  it('treats non-directional relationships as one durable edge regardless of input order', () => {
    const { campaign, campaignId, relationships, service } = createServiceHarness({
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

    service.registerNarrativeRef(campaign, {
      refKind: 'npc',
      refId: 'seer',
      displayName: 'The Seer'
    });
    service.registerNarrativeRef(campaign, {
      refKind: 'npc',
      refId: 'oracle',
      displayName: 'The Oracle'
    });

    const first = service.upsertRelationshipState(campaign, {
      kind: 'bond',
      source: { kind: 'npc', id: 'seer' },
      target: { kind: 'npc', id: 'oracle' },
      summary: 'The seer and oracle share a long-standing bond.'
    });

    const reversed = service.upsertRelationshipState(campaign, {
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

  it('enforces relationship value modes before persisting writes', () => {
    const { campaign, campaignId, relationships, service } = createServiceHarness({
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

    service.registerNarrativeRef(campaign, {
      refKind: 'npc',
      refId: 'warden_elsa',
      displayName: 'Warden Elsa'
    });

    expect(() =>
      service.upsertRelationshipState(campaign, {
        kind: 'trust',
        source: { kind: 'character', id: 'pc_1' },
        target: { kind: 'npc', id: 'warden_elsa' },
        summary: 'Nim trusts Elsa.',
        rankKey: 'trusted'
      })
    ).toThrow(/does not allow rankKey/i);

    expect(() =>
      service.upsertRelationshipState(campaign, {
        kind: 'standing',
        source: { kind: 'character', id: 'pc_1' },
        target: { kind: 'npc', id: 'warden_elsa' },
        summary: 'Nim has standing with Elsa.',
        strengthValue: 2
      })
    ).toThrow(/does not allow strengthValue/i);

    expect(() =>
      service.upsertRelationshipState(campaign, {
        kind: 'bond',
        source: { kind: 'character', id: 'pc_1' },
        target: { kind: 'npc', id: 'warden_elsa' },
        summary: 'Nim and Elsa are bound by oath.',
        strengthValue: 1
      })
    ).toThrow(/does not allow numeric or ranked values/i);

    expect(relationships.listByCampaign(campaignId)).toEqual([]);
  });

  it('validates consequence detail against the declared module detail schema', () => {
    const { campaign, campaignId, consequences, service } = createServiceHarness();

    service.registerNarrativeRef(campaign, {
      refKind: 'npc',
      refId: 'warden_elsa',
      displayName: 'Warden Elsa'
    });

    expect(() =>
      service.recordNarrativeConsequence(campaign, {
        kind: 'favor_owed',
        subject: { kind: 'character', id: 'pc_1' },
        target: { kind: 'campaign', id: campaignId },
        scope: 'campaign',
        summary: 'Missing the required debt field.',
        detail: {}
      })
    ).toThrow(/detail validation failed/i);

    expect(() =>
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
    ).toThrow(/detail validation failed/i);

    expect(consequences.listByCampaign(campaignId)).toEqual([]);
  });

  it('creates threads without ids and advances them by explicit threadId without implicit promotion changes', () => {
    const { campaign, campaignId, service, threads } = createServiceHarness();

    service.registerNarrativeRef(campaign, {
      refKind: 'location',
      refId: 'broken_watchtower',
      displayName: 'Broken Watchtower'
    });

    const created = service.advanceNarrativeThread(campaign, {
      kind: 'unresolved_debt',
      title: 'Debt to the watchtower',
      subject: { kind: 'campaign', id: campaignId },
      target: { kind: 'location', id: 'broken_watchtower' },
      summary: 'Nim promised to return with timber.'
    });

    const promoted = service.promoteNarrativeState(campaign, {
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

    const advanced = service.advanceNarrativeThread(campaign, {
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

  it('rejects thread update attempts that change stored identity or supplied immutable fields', () => {
    const { campaign, campaignId, service } = createServiceHarness();

    service.registerNarrativeRef(campaign, {
      refKind: 'location',
      refId: 'broken_watchtower',
      displayName: 'Broken Watchtower'
    });
    service.registerNarrativeRef(campaign, {
      refKind: 'location',
      refId: 'old_quarry',
      displayName: 'Old Quarry'
    });

    const thread = service.advanceNarrativeThread(campaign, {
      kind: 'unresolved_debt',
      title: 'Debt to the watchtower',
      subject: { kind: 'campaign', id: campaignId },
      target: { kind: 'location', id: 'broken_watchtower' },
      summary: 'The wardens expect repayment.'
    });

    expect(() =>
      service.advanceNarrativeThread(campaign, {
        threadId: thread.id,
        kind: 'other_kind',
        title: 'Debt to the watchtower',
        subject: { kind: 'campaign', id: campaignId },
        target: { kind: 'location', id: 'broken_watchtower' },
        summary: 'This should be rejected.'
      })
    ).toThrow(/cannot change thread kind/i);

    expect(() =>
      service.advanceNarrativeThread(campaign, {
        threadId: thread.id,
        kind: 'unresolved_debt',
        title: 'Debt to the watchtower',
        subject: { kind: 'campaign', id: campaignId },
        target: { kind: 'location', id: 'broken_watchtower' },
        summary: 'This should be rejected.',
        visibility: 'gm_hidden'
      })
    ).toThrow(/cannot change thread visibility/i);

    expect(() =>
      service.advanceNarrativeThread(campaign, {
        threadId: thread.id,
        kind: 'unresolved_debt',
        title: 'Debt to the watchtower',
        subject: { kind: 'campaign', id: campaignId },
        target: { kind: 'location', id: 'old_quarry' },
        summary: 'This should be rejected.'
      })
    ).toThrow(/cannot change thread target/i);

    service.promoteNarrativeState(campaign, {
      stateType: 'thread',
      stateId: thread.id,
      promotion: 'gm_context'
    });

    expect(() =>
      service.advanceNarrativeThread(campaign, {
        threadId: thread.id,
        kind: 'unresolved_debt',
        title: 'Debt to the watchtower',
        subject: { kind: 'campaign', id: campaignId },
        target: { kind: 'location', id: 'broken_watchtower' },
        summary: 'This should be rejected.',
        promotion: 'none'
      })
    ).toThrow(/cannot change thread promotion/i);
  });

  it('requires explicit terminal resolution inputs and enforces per-record-type transitions', () => {
    const { campaign, campaignId, consequences, relationships, service, threads } =
      createServiceHarness();

    service.registerNarrativeRef(campaign, {
      refKind: 'npc',
      refId: 'warden_elsa',
      displayName: 'Warden Elsa'
    });
    service.registerNarrativeRef(campaign, {
      refKind: 'location',
      refId: 'broken_watchtower',
      displayName: 'Broken Watchtower'
    });

    const relationship = service.upsertRelationshipState(campaign, {
      kind: 'trust',
      source: { kind: 'character', id: 'pc_1' },
      target: { kind: 'npc', id: 'warden_elsa' },
      summary: 'Nim trusts Elsa.'
    });
    const consequence = service.recordNarrativeConsequence(campaign, {
      kind: 'favor_owed',
      subject: { kind: 'character', id: 'pc_1' },
      target: { kind: 'campaign', id: campaignId },
      scope: 'campaign',
      summary: 'A debt remains outstanding.',
      detail: { debt: 'tower repairs' }
    });
    const thread = service.advanceNarrativeThread(campaign, {
      kind: 'unresolved_debt',
      title: 'Debt to the watchtower',
      subject: { kind: 'campaign', id: campaignId },
      target: { kind: 'location', id: 'broken_watchtower' },
      summary: 'The work is not yet complete.'
    });

    expect(() =>
      service.resolveNarrativeState(campaign, {
        stateType: 'thread',
        stateId: thread.id,
        terminalStatus: 'retired',
        reasonCode: 'invalid_for_threads'
      })
    ).toThrow(/invalid terminal transition for thread/i);

    expect(() =>
      service.resolveNarrativeState(campaign, {
        stateType: 'relationship',
        stateId: relationship.id,
        terminalStatus: 'retired',
        reasonCode: ''
      })
    ).toThrow(/reasonCode/i);

    expect(() =>
      service.resolveNarrativeState(campaign, {
        stateType: 'consequence',
        stateId: consequence.id,
        terminalStatus: 'resolved',
        reasonCode: 'bad_replacement',
        replacementStateId: 'missing_state'
      })
    ).toThrow(/replacement narrative state not found/i);

    const resolved = service.resolveNarrativeState(campaign, {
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

  it('lists narrative state by category for the active campaign', () => {
    const { campaign, campaignId, service } = createServiceHarness();

    service.registerNarrativeRef(campaign, {
      refKind: 'npc',
      refId: 'warden_elsa',
      displayName: 'Warden Elsa'
    });
    service.registerNarrativeRef(campaign, {
      refKind: 'location',
      refId: 'broken_watchtower',
      displayName: 'Broken Watchtower'
    });

    const relationship = service.upsertRelationshipState(campaign, {
      kind: 'trust',
      source: { kind: 'character', id: 'pc_1' },
      target: { kind: 'npc', id: 'warden_elsa' },
      summary: 'Nim trusts Elsa.'
    });
    const consequence = service.recordNarrativeConsequence(campaign, {
      kind: 'favor_owed',
      subject: { kind: 'character', id: 'pc_1' },
      target: { kind: 'campaign', id: campaignId },
      scope: 'campaign',
      summary: 'A debt remains outstanding.',
      detail: { debt: 'tower repairs' }
    });
    const thread = service.advanceNarrativeThread(campaign, {
      kind: 'unresolved_debt',
      title: 'Debt to the watchtower',
      subject: { kind: 'campaign', id: campaignId },
      target: { kind: 'location', id: 'broken_watchtower' },
      summary: 'The work is not yet complete.'
    });

    expect(service.listNarrativeState(campaign)).toEqual({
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
