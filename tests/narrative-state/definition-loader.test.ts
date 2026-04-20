import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadNarrativeDefinitions } from '../../src/narrative-state/definition-loader.js';

describe('loadNarrativeDefinitions', () => {
  it('parses role-aware relationship, consequence, and thread definitions', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'narrative-defs-'));
    const filePath = path.join(root, 'definitions.yaml');

    mkdirSync(root, { recursive: true });
    writeFileSync(
      filePath,
      [
        'relationshipKinds:',
        '  - id: trust',
        '    sourceKinds: [character, npc]',
        '    targetKinds: [character, npc]',
        '    directional: true',
        '    valueMode: integer',
        '    defaultVisibility: public',
        '    allowVisibilityOverride: false',
        'consequenceKinds:',
        '  - id: favor_owed',
        '    subjectKinds: [character, campaign]',
        '    targetKinds: [npc, campaign]',
        '    scopes: [campaign]',
        '    detailSchema: favor_owed',
        '    defaultVisibility: owner_audit',
        '    allowedVisibilityOverrides: [gm_hidden, reveal_later]',
        'detailSchemas:',
        '  favor_owed:',
        '    type: object',
        '    required: [debt]',
        '    additionalProperties: false',
        '    properties:',
        '      debt:',
        '        type: string',
        '        minLength: 1',
        'threadKinds:',
        '  - id: unresolved_debt',
        '    subjectKinds: [character, campaign]',
        '    targetKinds: [npc, location, campaign]',
        '    defaultVisibility: public',
        '    allowVisibilityOverride: true'
      ].join('\n'),
      'utf8'
    );

    expect(loadNarrativeDefinitions(filePath)).toEqual({
      relationshipKinds: [
        expect.objectContaining({
          id: 'trust',
          sourceKinds: ['character', 'npc'],
          targetKinds: ['character', 'npc'],
          directional: true,
          valueMode: 'integer',
          defaultVisibility: 'public',
          allowVisibilityOverride: false
        })
      ],
      consequenceKinds: [
        expect.objectContaining({
          id: 'favor_owed',
          subjectKinds: ['character', 'campaign'],
          targetKinds: ['npc', 'campaign'],
          scopes: ['campaign'],
          detailSchema: 'favor_owed',
          defaultVisibility: 'owner_audit',
          allowedVisibilityOverrides: ['gm_hidden', 'reveal_later']
        })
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
        expect.objectContaining({
          id: 'unresolved_debt',
          targetKinds: ['npc', 'location', 'campaign']
        })
      ]
    });
  });

  it('normalizes padded kind ids', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'narrative-defs-'));
    const filePath = path.join(root, 'definitions.yaml');

    mkdirSync(root, { recursive: true });
    writeFileSync(
      filePath,
      [
        'relationshipKinds:',
        '  - id: " trust "',
        '    sourceKinds: [character]',
        '    targetKinds: [npc]',
        '    directional: true',
        '    defaultVisibility: public'
      ].join('\n'),
      'utf8'
    );

    expect(loadNarrativeDefinitions(filePath).relationshipKinds[0]?.id).toBe('trust');
  });

  it('rejects mutually exclusive visibility override policies', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'narrative-defs-'));
    const filePath = path.join(root, 'definitions.yaml');

    mkdirSync(root, { recursive: true });
    writeFileSync(
      filePath,
      [
        'threadKinds:',
        '  - id: thread_one',
        '    subjectKinds: [character]',
        '    targetKinds: [campaign]',
        '    defaultVisibility: public',
        '    allowVisibilityOverride: true',
        '    allowedVisibilityOverrides: [gm_hidden]'
      ].join('\n'),
      'utf8'
    );

    expect(() => loadNarrativeDefinitions(filePath)).toThrowError(
      /Only one visibility override mechanism may be declared/
    );
  });

  it('rejects duplicate ids within a kind collection', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'narrative-defs-'));
    const filePath = path.join(root, 'definitions.yaml');

    mkdirSync(root, { recursive: true });
    writeFileSync(
      filePath,
      [
        'consequenceKinds:',
        '  - id: shared_id',
        '    subjectKinds: [character]',
        '    targetKinds: [campaign]',
        '    scopes: [campaign]',
        '    detailSchema: shared_id',
        '    defaultVisibility: public',
        '  - id: shared_id',
        '    subjectKinds: [character]',
        '    targetKinds: [campaign]',
        '    scopes: [campaign]',
        '    detailSchema: shared_id',
        '    defaultVisibility: public',
        'detailSchemas:',
        '  shared_id:',
        '    type: object'
      ].join('\n'),
      'utf8'
    );

    expect(() => loadNarrativeDefinitions(filePath)).toThrowError(/duplicate consequenceKind id/i);
  });

  it('rejects consequence kinds that reference missing detail schema ids', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'narrative-defs-'));
    const filePath = path.join(root, 'definitions.yaml');

    mkdirSync(root, { recursive: true });
    writeFileSync(
      filePath,
      [
        'consequenceKinds:',
        '  - id: favor_owed',
        '    subjectKinds: [character]',
        '    targetKinds: [campaign]',
        '    scopes: [campaign]',
        '    detailSchema: favor_owed',
        '    defaultVisibility: public',
        'detailSchemas:',
        '  some_other_schema:',
        '    type: object'
      ].join('\n'),
      'utf8'
    );

    expect(() => loadNarrativeDefinitions(filePath)).toThrowError(/missing detail schema/i);
  });
});
