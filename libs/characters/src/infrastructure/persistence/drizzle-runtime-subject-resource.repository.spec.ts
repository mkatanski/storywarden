import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { drizzleDatabaseOn, sqliteError } from '@storywarden/core/testing';
import { DrizzleRuntimeSubjectResourceRepository } from './drizzle-runtime-subject-resource.repository';

const LONG_AGO = '2000-01-01 00:00:00';
const pc1: RuntimeSubjectRef = { kind: 'character', id: 'pc_1' };
// An encounter entity may share a character's id; the subject kind keeps their rows apart.
const entity1: RuntimeSubjectRef = { kind: 'encounter_entity', id: 'pc_1' };

function seedRepository() {
  const db = createDatabase(':memory:');
  runMigrations(db);

  return { db, resources: new DrizzleRuntimeSubjectResourceRepository(drizzleDatabaseOn(db)) };
}

describe('DrizzleRuntimeSubjectResourceRepository', () => {
  it('updates the values of an existing resource, keeps its creation time and refreshes its update time', () => {
    const { db, resources } = seedRepository();
    resources.upsert({
      subject: pc1,
      resourceId: 'stamina',
      currentValue: 6,
      maxValue: 6,
      visibility: 'public'
    });
    db.prepare('UPDATE runtime_subject_resource_states SET created_at = ?, updated_at = ?').run(
      LONG_AGO,
      LONG_AGO
    );

    resources.upsert({
      subject: pc1,
      resourceId: 'stamina',
      currentValue: 2,
      maxValue: 8,
      visibility: 'gm_hidden'
    });
    const stored = resources.get(pc1, 'stamina');

    expect(stored).toEqual(
      expect.objectContaining({ currentValue: 2, maxValue: 8, visibility: 'gm_hidden' })
    );
    expect(stored?.createdAt).toBe(LONG_AGO);
    expect(stored?.updatedAt).not.toBe(LONG_AGO);
  });

  it("lists one subject's resources by resource id and deletes only that subject's", () => {
    const { resources } = seedRepository();
    for (const resourceId of ['zeal', 'arcana', 'stamina']) {
      resources.upsert({
        subject: pc1,
        resourceId,
        currentValue: 1,
        maxValue: 1,
        visibility: 'public'
      });
    }
    resources.upsert({
      subject: entity1,
      resourceId: 'stamina',
      currentValue: 3,
      maxValue: 3,
      visibility: 'public'
    });

    expect(resources.listBySubject(pc1).map((row) => row.resourceId)).toEqual([
      'arcana',
      'stamina',
      'zeal'
    ]);
    expect(resources.get(pc1, 'missing')).toBeNull();

    resources.deleteBySubject(pc1);

    expect(resources.listBySubject(pc1)).toEqual([]);
    expect(resources.listBySubject(entity1)).toEqual([
      expect.objectContaining({ subject: entity1, resourceId: 'stamina', currentValue: 3 })
    ]);
  });

  it('keeps the driver error of a value the table rejects', () => {
    const { resources } = seedRepository();

    expect(() => {
      resources.upsert({
        subject: pc1,
        resourceId: 'stamina',
        currentValue: -1,
        maxValue: 6,
        visibility: 'public'
      });
    }).toThrow(
      expect.objectContaining({
        message:
          "CHECK constraint failed: typeof(current_value) = 'integer' AND current_value >= 0",
        ...sqliteError('SQLITE_CONSTRAINT_CHECK')
      })
    );
  });
});
