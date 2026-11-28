import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import type { SessionContext } from '@storywarden/shared/domain';
import { closeCharacters, openCharacters } from '@storywarden/characters/testing';
import { RegistryCharactersSystemSource } from '@storywarden/game-systems';
import { openPlayStorage, type PlayStorage } from '../../testing/play-storage';
import { campaignContextOf, sessionContextOf } from '../play-contexts';
import { CharacterHandles } from './campaign-characters';

const SYSTEM_MODULE_ID = 'example-fantasy';
const SYSTEM_MODULE_VERSION = '0.2.0';
const SESSION_ID = 'session-1';

const tempDirs: string[] = [];
const openStorages: PlayStorage[] = [];

async function createFixture(options: { withSession: boolean }) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-characters-'));
  tempDirs.push(dir);

  const storage = openPlayStorage(path.join(dir, 'codex-dm.sqlite'));
  openStorages.push(storage);

  const campaignId = storage.campaign.campaigns.create({
    name: 'Characters',
    playMode: 'solo',
    systemModuleId: SYSTEM_MODULE_ID,
    systemModuleVersion: SYSTEM_MODULE_VERSION
  });
  const campaign = campaignContextOf({
    id: campaignId,
    systemModuleId: SYSTEM_MODULE_ID,
    systemModuleVersion: SYSTEM_MODULE_VERSION
  });
  let session: SessionContext | null = null;

  if (options.withSession) {
    storage.campaign.sessions.ensure({ id: SESSION_ID, campaignId, title: 'Session' });
    session = sessionContextOf(campaign, SESSION_ID, () => undefined);
  }

  const { commandBus, queryBus, published } = await openCharacters({
    providers: storage.characters,
    systems: new RegistryCharactersSystemSource(storage.systems),
    rulesLookups: storage.rulesLookups,
    eventLog: storage.eventLog,
    transaction: storage.transaction
  });
  const characters = new CharacterHandles(commandBus, queryBus).forCampaign({
    campaign,
    suggest: () =>
      Promise.resolve({
        narrative: { origin: 'Moss-road caravan child' },
        stepPrompt: 'Scout or Hedge Mage?',
        suggestedStepId: 'archetype'
      }),
    session
  });
  const eventKinds = () => storage.eventLog.listRecent(SESSION_ID, 100).map((event) => event.kind);

  return { storage, campaignId, characters, eventKinds, published };
}

afterEach(async () => {
  await closeCharacters();

  for (const storage of openStorages.splice(0)) {
    storage.db.close();
  }

  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('CharacterHandles', () => {
  it('imports a template and records character_imported and character_state_reconciled with a session', async () => {
    const { characters, eventKinds, published } = await createFixture({ withSession: true });

    const { characterId } = await characters.importTemplate('apprentice-scout');

    expect(characterId).toEqual(expect.any(String));
    expect(eventKinds()).toEqual(
      expect.arrayContaining(['character_imported', 'character_state_reconciled'])
    );
    expect(published[0]).toEqual(
      expect.objectContaining({ characterId, sourceLibraryId: 'apprentice-scout' })
    );
  });

  it('writes no events without a session and the character is playable afterwards', async () => {
    const { storage, characters } = await createFixture({ withSession: false });

    await characters.importTemplate('apprentice-scout');

    expect(await characters.hasPlayableCharacter()).toBe(true);
    expect(await characters.list()).toHaveLength(1);
    expect(storage.eventLog.listRecent(SESSION_ID, 100)).toEqual([]);
    const rows = storage.db.prepare('SELECT COUNT(*) AS count FROM event_log').get() as {
      count: number;
    };
    expect(rows.count).toBe(0);
  });

  it('opens before the campaign has a session, and opening writes and indexes nothing', async () => {
    const { storage, campaignId } = await createFixture({ withSession: false });
    const countRows = (table: 'event_log' | 'rules_sections') =>
      (storage.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

    expect(storage.campaign.sessions.listByCampaign(campaignId)).toEqual([]);
    expect(countRows('event_log')).toBe(0);
    expect(countRows('rules_sections')).toBe(0);
    expect(storage.rules.search({ packId: 'example-fantasy@0.2.0', term: 'initiative' })).toEqual(
      []
    );
  });

  it('continues a draft step by step and returns completed with the character id', async () => {
    const { characters } = await createFixture({ withSession: false });

    const draft = await characters.startDraft('sharp-eyed traveler');
    expect(draft.nextPrompt).toContain('Scout or Hedge Mage?');
    expect(characters.activeDraft()?.draftId).toBe(draft.draftId);

    const first = await characters.choose('scout');
    expect(first).toMatchObject({ ok: true, value: { status: 'continued' } });

    const second = await characters.choose('Moss-road caravan child');
    expect(second).toMatchObject({ ok: true, value: { status: 'completed' } });
    expect(characters.activeDraft()).toBeNull();
    expect(await characters.list()).toHaveLength(1);
  });

  it('applies a free value when the step has no options', async () => {
    const { characters } = await createFixture({ withSession: false });

    await characters.startDraft('sharp-eyed traveler');
    await characters.choose('scout');
    const result = await characters.choose('River watch');

    expect(result).toMatchObject({ ok: true, value: { status: 'completed' } });
  });

  it('returns no_active_draft when choose runs without a draft', async () => {
    const { characters } = await createFixture({ withSession: false });

    expect(await characters.choose('scout')).toEqual({
      ok: false,
      error: { kind: 'no_active_draft' }
    });
  });

  it('returns no_characters from exportFirst and reloadFirst on an empty campaign', async () => {
    const { characters } = await createFixture({ withSession: false });

    expect(await characters.exportFirst()).toEqual({ ok: false, error: { kind: 'no_characters' } });
    expect(await characters.reloadFirst()).toEqual({ ok: false, error: { kind: 'no_characters' } });
  });

  it('records character_creation_started when a draft starts in a session', async () => {
    const { characters, eventKinds } = await createFixture({ withSession: true });

    await characters.startDraft('sharp-eyed traveler');

    expect(eventKinds()).toContain('character_creation_started');
  });
});
