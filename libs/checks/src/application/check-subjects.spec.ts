import { afterEach, describe, expect, it } from 'vitest';
import { closeChecks, openChecks } from '../testing/checks-fixture';
import { checksSession } from '../testing/checks-systems';
import type { CheckSubject } from '../domain/check.types';
import { CheckSubjectNotFoundError } from '../domain/check-subject-not-found.error';
import { CheckSubjects } from './check-subjects';

afterEach(closeChecks);

const hero: CheckSubject = { moduleSheet: { name: 'Hero' }, derivedCache: {} };

async function createSubjects() {
  const { moduleRef } = await openChecks([], (subject) =>
    subject.kind === 'character' && subject.id === 'pc-1' ? hero : null
  );

  return moduleRef.get(CheckSubjects);
}

describe('CheckSubjects', () => {
  it('returns the runtime subject a reference names', async () => {
    expect((await createSubjects()).find(checksSession, { kind: 'character', id: 'pc-1' })).toBe(
      hero
    );
  });

  it('rejects an invalid reference and names the missing subject by kind', async () => {
    const subjects = await createSubjects();

    expect(() => subjects.find(checksSession, 'pc-1')).toThrow(
      'Resolution subject not found: invalid subject reference'
    );
    expect(() => subjects.find(checksSession, { kind: 'character', id: 'pc-2' })).toThrow(
      'Resolution character not found: pc-2'
    );
    expect(() => subjects.find(checksSession, { kind: 'encounter_entity', id: 'npc-1' })).toThrow(
      'Resolution subject not found: encounter_entity:npc-1'
    );
    expect(() => subjects.find(checksSession, 'pc-1')).toThrow(CheckSubjectNotFoundError);
  });

  it('looks the subjects up in the session of the call', async () => {
    const subjects = await createSubjects();

    expect(() =>
      subjects.find(
        { ...checksSession, campaignId: 'campaign-2' },
        { kind: 'character', id: 'pc-1' }
      )
    ).toThrow('Resolution character not found: pc-1');
    expect(() =>
      subjects.find({ ...checksSession, sessionId: 'session-2' }, { kind: 'character', id: 'pc-1' })
    ).toThrow('Resolution character not found: pc-1');
  });
});
