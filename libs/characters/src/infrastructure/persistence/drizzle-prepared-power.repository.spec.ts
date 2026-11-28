import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { drizzleDatabaseOn } from '@storywarden/core/testing';
import { DrizzlePreparedPowerRepository } from './drizzle-prepared-power.repository';

const LONG_AGO = '2000-01-01 00:00:00';
const pc1: RuntimeSubjectRef = { kind: 'character', id: 'pc_1' };
const entity1: RuntimeSubjectRef = { kind: 'encounter_entity', id: 'pc_1' };
const bless = { kind: 'spell', id: 'bless' };

function seedRepository() {
  const db = createDatabase(':memory:');
  runMigrations(db);

  return { db, powers: new DrizzlePreparedPowerRepository(drizzleDatabaseOn(db)) };
}

describe('DrizzlePreparedPowerRepository', () => {
  it('returns the stored row of a prepared power, and the first row when it is prepared again', () => {
    const { db, powers } = seedRepository();

    expect(powers.create({ owner: pc1, powerRef: bless })).toEqual({
      owner: pc1,
      powerRef: bless,
      preparedAt: expect.any(String)
    });

    db.prepare('UPDATE prepared_power_states SET prepared_at = ?').run(LONG_AGO);

    expect(powers.create({ owner: pc1, powerRef: bless })).toEqual({
      owner: pc1,
      powerRef: bless,
      preparedAt: LONG_AGO
    });
    expect(powers.listByOwner(pc1)).toHaveLength(1);
  });

  it("lists one owner's powers by kind, then id", () => {
    const { powers } = seedRepository();
    powers.create({ owner: pc1, powerRef: bless });
    powers.create({ owner: pc1, powerRef: { kind: 'spell', id: 'aid' } });
    powers.create({ owner: pc1, powerRef: { kind: 'feat', id: 'zeal' } });
    powers.create({ owner: entity1, powerRef: { kind: 'feat', id: 'alert' } });

    expect(powers.listByOwner(pc1).map((row) => `${row.powerRef.kind}:${row.powerRef.id}`)).toEqual(
      ['feat:zeal', 'spell:aid', 'spell:bless']
    );
  });

  it('deletes one power of one owner', () => {
    const { powers } = seedRepository();
    powers.create({ owner: pc1, powerRef: bless });
    powers.create({ owner: pc1, powerRef: { kind: 'spell', id: 'aid' } });
    powers.create({ owner: entity1, powerRef: bless });

    powers.delete(pc1, bless);

    expect(powers.get(pc1, bless)).toBeNull();
    expect(powers.get(pc1, { kind: 'spell', id: 'aid' })).not.toBeNull();
    expect(powers.get(entity1, bless)).not.toBeNull();
  });
});
