import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '../../support/expect.js';
import { loadPinnedSystemModule } from '#domains/game-system/module-loader.js';
import { DEFAULT_SYSTEMS_ROOT } from '#domains/game-system/module-root.js';
import { createCampaignRuntime } from '#composition/campaign-runtime.js';
import { createSessionRuntime } from '#composition/session-runtime.js';
import { openStorage, type Storage } from '#composition/storage.js';
import { createCampaignCharacters } from '#use-cases/characters/campaign-characters.js';
import { builtInAdvancementProviders } from '#composition/advancement-providers.js';

const SYSTEM_MODULE_ID = 'example-fantasy';
const SYSTEM_MODULE_VERSION = '0.2.0';
const SESSION_ID = 'session-1';

const tempDirs: string[] = [];
const openStorages: Storage[] = [];

async function createFixture(options: { withSession: boolean }) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-characters-'));
  tempDirs.push(dir);

  const storage = openStorage(path.join(dir, 'codex-dm.sqlite'));
  openStorages.push(storage);

  const campaignId = storage.campaign.campaigns.create({
    name: 'Characters',
    playMode: 'solo',
    systemModuleId: SYSTEM_MODULE_ID,
    systemModuleVersion: SYSTEM_MODULE_VERSION
  });
  const campaignRuntime = createCampaignRuntime(storage, {
    campaign: {
      id: campaignId,
      systemModuleId: SYSTEM_MODULE_ID,
      systemModuleVersion: SYSTEM_MODULE_VERSION
    },
    system: loadPinnedSystemModule(
      DEFAULT_SYSTEMS_ROOT,
      SYSTEM_MODULE_ID,
      SYSTEM_MODULE_VERSION,
      builtInAdvancementProviders
    ),
    advancementProviders: builtInAdvancementProviders,
    generateCharacterSuggestion: () =>
      Promise.resolve({
        narrative: { origin: 'Moss-road caravan child' },
        stepPrompt: 'Scout or Hedge Mage?',
        suggestedStepId: 'archetype'
      })
  });
  let session = null;

  if (options.withSession) {
    storage.campaign.sessions.ensure({ id: SESSION_ID, campaignId, title: 'Session' });
    const sessionRuntime = createSessionRuntime(campaignRuntime, {
      sessionId: SESSION_ID,
      getEventMetadata: () => undefined,
      turnContextAvailable: true,
      saveCheckpoint: () => Promise.reject(new Error('saveCheckpoint is not used here'))
    });
    session = {
      sessionId: SESSION_ID,
      eventLog: storage.audit.eventLog,
      reconciliationRecorder: sessionRuntime.actors.reconciliationRecorder
    };
  }

  const characters = createCampaignCharacters({
    campaignId,
    transaction: storage.transaction,
    runtime: campaignRuntime.actors,
    session
  });
  const eventKinds = () =>
    storage.audit.eventLog.listRecent(SESSION_ID, 100).map((event) => event.kind);

  return { storage, characters, eventKinds };
}

afterEach(async () => {
  for (const storage of openStorages.splice(0)) {
    storage.db.close();
  }

  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('createCampaignCharacters', () => {
  it('imports a template and records character_imported and character_state_reconciled with a session', async () => {
    const { characters, eventKinds } = await createFixture({ withSession: true });

    const { characterId } = characters.importTemplate('apprentice-scout');

    expect(characterId).toEqual(expect.any(String));
    expect(eventKinds()).toEqual(
      expect.arrayContaining(['character_imported', 'character_state_reconciled'])
    );
  });

  it('writes no events without a session and the character is playable afterwards', async () => {
    const { storage, characters } = await createFixture({ withSession: false });

    characters.importTemplate('apprentice-scout');

    expect(characters.hasPlayableCharacter()).toBe(true);
    expect(characters.list()).toHaveLength(1);
    expect(storage.audit.eventLog.listRecent(SESSION_ID, 100)).toEqual([]);
    const rows = storage.db.prepare('SELECT COUNT(*) AS count FROM event_log').get() as {
      count: number;
    };
    expect(rows.count).toBe(0);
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
    expect(characters.list()).toHaveLength(1);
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

    expect(characters.exportFirst()).toEqual({ ok: false, error: { kind: 'no_characters' } });
    expect(characters.reloadFirst()).toEqual({ ok: false, error: { kind: 'no_characters' } });
  });

  it('records character_creation_started when a draft starts in a session', async () => {
    const { characters, eventKinds } = await createFixture({ withSession: true });

    await characters.startDraft('sharp-eyed traveler');

    expect(eventKinds()).toContain('character_creation_started');
  });
});
