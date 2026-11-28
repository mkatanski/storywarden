import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import {
  drizzleDatabaseOn,
  openTracedDatabase,
  type TracedDatabase
} from '@storywarden/core/testing';
import { ReasonCode } from '../../domain/value-objects/reason-code';
import { ResourceAmount } from '../../domain/value-objects/resource-amount';
import { DrizzleRuntimeSubjectEffectRepository } from './drizzle-runtime-subject-effect.repository';
import { DrizzleRuntimeSubjectResourceRepository } from './drizzle-runtime-subject-resource.repository';
import { DrizzleRuntimeSubjectStateRepository } from './drizzle-runtime-subject-state.repository';

const pc1 = { kind: 'character', id: 'pc_1' } as const;
const reason = ReasonCode.of('test');

const openDatabases: TracedDatabase[] = [];

afterEach(() => {
  for (const { connection } of openDatabases.splice(0)) {
    connection.close();
  }
});

/** The writes the connection ran since the seed, each as its verb and table. */
function writes(traced: TracedDatabase): string[] {
  return traced.statements.flatMap((statement) => {
    const write = /^\s*(INSERT INTO|UPDATE|DELETE FROM)\s+"?(\w+)"?/i.exec(statement);

    return write ? [`${write[1].toUpperCase()} ${write[2]}`] : [];
  });
}

/**
 * The repository over a traced database with `pc_1`'s `stamina` at 2/6, an active `guard` in the
 * `stance` slot, and an expired `haste`.
 */
function seeded() {
  const traced = openTracedDatabase();
  openDatabases.push(traced);
  const drizzle = drizzleDatabaseOn(traced.connection);
  const resources = new DrizzleRuntimeSubjectResourceRepository(drizzle);
  const effects = new DrizzleRuntimeSubjectEffectRepository(drizzle);

  resources.upsert({
    subject: pc1,
    resourceId: 'stamina',
    currentValue: 2,
    maxValue: 6,
    visibility: 'public'
  });
  effects.create({
    id: 'fx_guard',
    subject: pc1,
    effectId: 'guard',
    status: 'active',
    visibility: 'public',
    exclusiveSlotKey: 'stance',
    durationJson: '{ "kind": "indefinite" }',
    stateJson: '{}',
    appliedAt: '2026-04-19T10:00:00.000Z'
  });
  effects.create({
    id: 'fx_haste',
    subject: pc1,
    effectId: 'haste',
    status: 'expired',
    visibility: 'public',
    durationJson: '{"kind":"indefinite"}',
    stateJson: '{}',
    appliedAt: '2026-04-19T09:00:00.000Z',
    endedAt: '2026-04-19T09:30:00.000Z'
  });
  traced.statements.length = 0;

  return { traced, resources, effects, states: new DrizzleRuntimeSubjectStateRepository(drizzle) };
}

describe('DrizzleRuntimeSubjectStateRepository', () => {
  it("loads the subject's resources and only its active effects", () => {
    const { states } = seeded();
    const state = states.load(pc1);

    expect(state.subjectRef).toEqual(pc1);
    expect(state.resource('stamina').pool.toData()).toEqual({ currentValue: 2, maxValue: 6 });
    expect(state.activeEffects().map((effect) => effect.id)).toEqual(['fx_guard']);
    expect(states.load({ kind: 'encounter_entity', id: 'wolf_1' }).activeEffects()).toEqual([]);
  });

  it('writes one statement per event, in the order the state applied them', () => {
    const { traced, states, resources, effects } = seeded();
    const state = states.load(pc1);

    state.spendResource('stamina', ResourceAmount.of(1), reason);
    state.applyEffect({
      effectStateId: 'fx_new',
      definition: {
        id: 'guard',
        visibility: 'gm_hidden',
        exclusiveSlotKey: 'stance',
        exclusiveBehavior: 'supersede',
        duration: { kind: 'step_count', counter: 'round', amount: 2 }
      },
      reasonCode: reason,
      state: { stacks: 2 }
    });
    traced.statements.length = 0;
    states.save(state);

    expect(writes(traced)).toEqual([
      'INSERT INTO runtime_subject_resource_states',
      'UPDATE runtime_subject_effect_states',
      'INSERT INTO runtime_subject_effect_states'
    ]);
    expect(resources.get(pc1, 'stamina')).toMatchObject({ currentValue: 1, maxValue: 6 });
    expect(effects.get('fx_guard')).toMatchObject({
      status: 'superseded',
      endedAt: expect.any(String),
      durationJson: '{ "kind": "indefinite" }'
    });
    expect(effects.get('fx_new')).toMatchObject({
      status: 'active',
      visibility: 'gm_hidden',
      exclusiveSlotKey: 'stance',
      durationJson: '{"kind":"step_count","counter":"round","remaining":2}',
      stateJson: '{"stacks":2}'
    });
  });

  it('writes nothing for a state that applied no event, and leaves the events it writes uncommitted', () => {
    const { traced, states } = seeded();
    const unchanged = states.load(pc1);
    const changed = states.load(pc1);

    states.save(unchanged);
    expect(writes(traced)).toEqual([]);

    changed.removeEffect('fx_guard', reason);
    states.save(changed);

    expect(writes(traced)).toEqual(['UPDATE runtime_subject_effect_states']);
    expect(changed.getUncommittedEvents()).toHaveLength(1);
  });
});
