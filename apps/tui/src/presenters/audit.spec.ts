import { describe, expect, it } from 'vitest';
import { presentAudit, presentTurnExplanation } from './audit';

describe('presentAudit', () => {
  it('reports an empty audit', () => {
    expect(presentAudit([])).toBe('Audit: no rolls or hidden mechanics recorded yet.');
  });

  it('reduces event-log entries to kind, turn id, payload and visibility, so each leads to /explain-turn', () => {
    expect(
      presentAudit([
        {
          eventId: 2,
          kind: 'dc_assigned',
          payload: { dc: 15, label: 'Survival' },
          visibility: 'owner_audit',
          turnId: 'turn-1',
          policyVersionId: 3,
          stateIds: ['state-1']
        }
      ])
    ).toBe(
      `Audit: ${JSON.stringify(
        [
          {
            kind: 'dc_assigned',
            turnId: 'turn-1',
            payload: { dc: 15, label: 'Survival' },
            visibility: 'owner_audit'
          }
        ],
        null,
        2
      )}`
    );
  });

  it('leaves the turn out of an event that belongs to no turn', () => {
    expect(
      presentAudit([
        {
          eventId: 3,
          kind: 'policy_change',
          payload: { changeKind: 'version_activated', version: 2 },
          visibility: 'owner_audit',
          turnId: null,
          policyVersionId: null
        }
      ])
    ).toBe(
      `Audit: ${JSON.stringify(
        [
          {
            kind: 'policy_change',
            payload: { changeKind: 'version_activated', version: 2 },
            visibility: 'owner_audit'
          }
        ],
        null,
        2
      )}`
    );
  });

  it('keeps structured owner-audit entries whole', () => {
    const entries = [
      {
        explanationRef: 'exp-2',
        eventId: 11,
        turnId: 'turn-2',
        policyVersionId: 2,
        stateIds: ['state-2', 'state-3'],
        visibility: 'gm_hidden' as const,
        decisionKind: 'hidden_dc',
        summary: 'Kept the DC hidden from the table.',
        outcomeEventId: 12,
        createdAt: '2026-04-19T11:00:00.000Z'
      }
    ];

    expect(presentAudit(entries)).toBe(`Audit: ${JSON.stringify(entries, null, 2)}`);
  });
});

describe('presentTurnExplanation', () => {
  const dossier = {
    turnId: 't1',
    sequence: 1,
    policyVersionId: 1,
    currentActivePolicyVersion: 2,
    playerInputEventId: 3,
    gmResponseEventId: 4,
    audit: []
  };

  it('reports a missing turn', () => {
    expect(presentTurnExplanation(null)).toBe('Explain turn: no recorded turn found.');
  });

  it('adds a message when nothing was recorded', () => {
    expect(presentTurnExplanation(dossier)).toBe(
      `Explain turn: ${JSON.stringify(
        {
          ...dossier,
          message: 'No rolls, hidden mechanics or policy-relevant decisions recorded for this turn.'
        },
        null,
        2
      )}`
    );
  });

  it('prints the turn audit as /audit prints entries: explanations whole, events reduced', () => {
    const explanation = {
      explanationRef: 'exp-1',
      eventId: 10,
      turnId: 't1',
      policyVersionId: 1,
      stateIds: [],
      visibility: 'owner_audit' as const,
      decisionKind: 'narrative_influence',
      summary: 'The omen redirects the party.',
      outcomeEventId: 4,
      createdAt: '2026-04-19T10:00:00.000Z'
    };
    const hiddenCheck = {
      eventId: 9,
      kind: 'resolution_resolved',
      payload: { total: 7, classification: 'failure' },
      visibility: 'gm_hidden' as const,
      turnId: 't1',
      policyVersionId: 1,
      createdAt: '2026-04-19T09:59:00.000Z'
    };

    expect(presentTurnExplanation({ ...dossier, audit: [explanation, hiddenCheck] })).toBe(
      `Explain turn: ${JSON.stringify(
        {
          ...dossier,
          audit: [
            explanation,
            {
              kind: 'resolution_resolved',
              turnId: 't1',
              payload: { total: 7, classification: 'failure' },
              visibility: 'gm_hidden'
            }
          ]
        },
        null,
        2
      )}`
    );
  });
});
