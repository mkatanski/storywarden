import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { drizzleDatabaseOn, sqliteError } from '@storywarden/core/testing';
import type { CreateRuntimeSubjectEffectInput } from '../../application/ports/runtime-subject-effect.repository';
import { DrizzleRuntimeSubjectEffectRepository } from './drizzle-runtime-subject-effect.repository';

const LONG_AGO = '2000-01-01 00:00:00';
const pc1: RuntimeSubjectRef = { kind: 'character', id: 'pc_1' };
const entity1: RuntimeSubjectRef = { kind: 'encounter_entity', id: 'pc_1' };

function seedRepository() {
  const db = createDatabase(':memory:');
  runMigrations(db);

  return { db, effects: new DrizzleRuntimeSubjectEffectRepository(drizzleDatabaseOn(db)) };
}

function effect(
  id: string,
  overrides: Partial<CreateRuntimeSubjectEffectInput> = {}
): CreateRuntimeSubjectEffectInput {
  return {
    id,
    subject: pc1,
    effectId: `effect_${id}`,
    status: 'active',
    visibility: 'public',
    durationJson: '{"kind":"indefinite"}',
    stateJson: '{}',
    appliedAt: '2026-04-19T10:00:00.000Z',
    ...overrides
  };
}

describe('DrizzleRuntimeSubjectEffectRepository', () => {
  it('reads back a created effect, with no slot and no end when none was given', () => {
    const { effects } = seedRepository();

    effects.create(effect('fx_1'));

    expect(effects.get('fx_1')).toEqual({
      id: 'fx_1',
      subject: pc1,
      effectId: 'effect_fx_1',
      status: 'active',
      visibility: 'public',
      exclusiveSlotKey: null,
      durationJson: '{"kind":"indefinite"}',
      stateJson: '{}',
      appliedAt: '2026-04-19T10:00:00.000Z',
      endedAt: null,
      createdAt: expect.any(String),
      updatedAt: expect.any(String)
    });
    expect(effects.get('missing')).toBeNull();
  });

  it("lists one subject's effects by application time, then id, and its active ones alone", () => {
    const { effects } = seedRepository();
    effects.create(effect('fx_b'));
    effects.create(effect('fx_a'));
    effects.create(
      effect('fx_c', {
        status: 'expired',
        appliedAt: '2026-04-19T09:00:00.000Z',
        endedAt: '2026-04-19T09:30:00.000Z'
      })
    );
    effects.create(effect('fx_entity', { subject: entity1 }));

    expect(effects.listBySubject(pc1).map((row) => row.id)).toEqual(['fx_c', 'fx_a', 'fx_b']);
    expect(effects.listActiveBySubject(pc1).map((row) => row.id)).toEqual(['fx_a', 'fx_b']);
  });

  it('sets the status and end of an effect, clearing the end when none is given', () => {
    const { db, effects } = seedRepository();
    effects.create(effect('fx_1'));
    db.prepare('UPDATE runtime_subject_effect_states SET created_at = ?, updated_at = ?').run(
      LONG_AGO,
      LONG_AGO
    );

    effects.updateStatus({ id: 'fx_1', status: 'expired', endedAt: '2026-04-19T11:00:00.000Z' });

    expect(effects.get('fx_1')).toEqual(
      expect.objectContaining({ status: 'expired', endedAt: '2026-04-19T11:00:00.000Z' })
    );
    expect(effects.get('fx_1')?.createdAt).toBe(LONG_AGO);
    expect(effects.get('fx_1')?.updatedAt).not.toBe(LONG_AGO);

    effects.updateStatus({ id: 'fx_1', status: 'superseded' });

    expect(effects.get('fx_1')).toEqual(
      expect.objectContaining({ status: 'superseded', endedAt: null })
    );
  });

  it('replaces the duration of an effect and leaves the others', () => {
    const { effects } = seedRepository();
    effects.create(effect('fx_1'));
    effects.create(effect('fx_2'));

    effects.updateDuration({ id: 'fx_1', durationJson: '{"kind":"step_count","remaining":3}' });

    expect(effects.get('fx_1')?.durationJson).toBe('{"kind":"step_count","remaining":3}');
    expect(effects.get('fx_2')?.durationJson).toBe('{"kind":"indefinite"}');
  });

  it("deletes only one subject's effects", () => {
    const { effects } = seedRepository();
    effects.create(effect('fx_1'));
    effects.create(effect('fx_entity', { subject: entity1 }));

    effects.deleteBySubject(pc1);

    expect(effects.listBySubject(pc1)).toEqual([]);
    expect(effects.listBySubject(entity1).map((row) => row.id)).toEqual(['fx_entity']);
  });

  it('keeps the driver error of a duplicate id', () => {
    const { effects } = seedRepository();
    effects.create(effect('fx_1'));

    expect(() => {
      effects.create(effect('fx_1'));
    }).toThrow(
      expect.objectContaining({
        message: 'UNIQUE constraint failed: runtime_subject_effect_states.id',
        ...sqliteError('SQLITE_CONSTRAINT_PRIMARYKEY')
      })
    );
  });
});
