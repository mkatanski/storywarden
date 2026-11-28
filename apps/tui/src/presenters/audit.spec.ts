import { describe, expect, it } from 'vitest';
import { presentAudit, presentTurnExplanation } from '#apps/tui/presenters/audit.js';

describe('presentAudit', () => {
  it('reports an empty audit', () => {
    expect(presentAudit([])).toBe('Audit: no hidden mechanics recorded yet.');
  });

  it('reduces event-log entries to kind, payload, and visibility', () => {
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
            payload: { dc: 15, label: 'Survival' },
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
    explanations: []
  };

  it('reports a missing turn', () => {
    expect(presentTurnExplanation(null)).toBe('Explain turn: no recorded turn found.');
  });

  it('adds a message when nothing was recorded', () => {
    expect(presentTurnExplanation(dossier)).toBe(
      `Explain turn: ${JSON.stringify(
        { ...dossier, message: 'No hidden or policy-relevant decisions recorded for this turn.' },
        null,
        2
      )}`
    );
  });

  it('prints the dossier with its explanations', () => {
    const full = {
      ...dossier,
      explanations: [
        {
          explanationRef: 'exp-1',
          eventId: 10,
          turnId: 't1',
          policyVersionId: 1,
          stateIds: [],
          visibility: 'owner_audit' as const,
          decisionKind: 'policy_change',
          summary: 'Activated policy v2.',
          outcomeEventId: null,
          createdAt: '2026-04-19T10:00:00.000Z'
        }
      ]
    };

    expect(presentTurnExplanation(full)).toBe(`Explain turn: ${JSON.stringify(full, null, 2)}`);
  });
});
