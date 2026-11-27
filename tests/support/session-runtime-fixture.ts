import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { defined } from './defined.js';
import { loadPinnedSystemModule } from '#domains/game-system/module-loader.js';
import { DEFAULT_SYSTEMS_ROOT } from '#domains/game-system/module-root.js';
import { createCampaignRuntime } from '#composition/campaign-runtime.js';
import type { SessionRuntimeInput } from '#composition/session-runtime.js';
import { openStorage, type Storage } from '#composition/storage.js';
import { builtInAdvancementProviders } from '#composition/advancement-providers.js';

/**
 * A campaign and a session on a temp database, with the campaign runtime built and a turn started,
 * for the tests of the session runtime and the session use cases built on it.
 */

export const SYSTEM_MODULE_ID = 'example-fantasy';
export const SYSTEM_MODULE_VERSION = '0.2.0';
export const SESSION_ID = 'session-1';

const tempDirs: string[] = [];
const openStorages: Storage[] = [];

export async function createSessionFixture(
  systemModuleId = SYSTEM_MODULE_ID,
  systemModuleVersion = SYSTEM_MODULE_VERSION
) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-session-runtime-'));
  tempDirs.push(dir);

  const storage = openStorage(path.join(dir, 'codex-dm.sqlite'));
  openStorages.push(storage);

  const campaignId = storage.campaign.campaigns.create({
    name: 'Session runtime',
    playMode: 'solo',
    systemModuleId,
    systemModuleVersion
  });
  storage.campaign.sessions.ensure({ id: SESSION_ID, campaignId, title: 'Session' });
  const turn = storage.audit.turns.start({ sessionId: SESSION_ID, policyVersionId: 1 });
  const campaignRuntime = createCampaignRuntime(storage, {
    campaign: { id: campaignId, systemModuleId, systemModuleVersion },
    system: loadPinnedSystemModule(
      DEFAULT_SYSTEMS_ROOT,
      systemModuleId,
      systemModuleVersion,
      builtInAdvancementProviders
    ),
    advancementProviders: builtInAdvancementProviders
  });

  return { storage, campaignId, turn, campaignRuntime };
}

export type SessionFixture = Awaited<ReturnType<typeof createSessionFixture>>;

/** Imports a scoped character and a copy pinned to an older module version, both without resources. */
export function seedCharactersNeedingReconciliation({
  storage,
  campaignId,
  campaignRuntime
}: SessionFixture) {
  const { characterId } = campaignRuntime.actors.characterService.importLibraryCharacter({
    campaignId,
    templateId: 'apprentice-scout'
  });
  const imported = defined(storage.actors.characters.get(characterId));

  storage.actors.runtimeSubjectResources.deleteBySubject({ kind: 'character', id: characterId });
  storage.actors.characters.upsert({
    ...imported,
    id: 'pc-old',
    systemModuleVersion: '0.1.0'
  });

  return characterId;
}

export function listEvents(storage: Storage, kind: string) {
  return storage.audit.eventLog.listRecent(SESSION_ID, 100).filter((event) => event.kind === kind);
}

/** Closes every fixture's storage and removes its temp dir; register it with `afterEach`. */
export async function closeSessionFixtures() {
  for (const storage of openStorages.splice(0)) {
    storage.db.close();
  }

  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
}

/** A session runtime input for the fixture's session, whose checkpoint saving is never called. */
export function sessionInput(overrides: Partial<SessionRuntimeInput> = {}): SessionRuntimeInput {
  return {
    sessionId: SESSION_ID,
    getEventMetadata: () => undefined,
    turnContextAvailable: true,
    saveCheckpoint: () => Promise.reject(new Error('saveCheckpoint is not used here')),
    ...overrides
  };
}
