import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '../support/expect.js';
import { defined } from '../support/defined.js';
import { loadPinnedSystemModule } from '#domains/game-system/module-loader.js';
import { DEFAULT_SYSTEMS_ROOT } from '#domains/game-system/module-root.js';
import { createCampaignRuntime } from '#composition/campaign-runtime.js';
import { createSessionRuntime, runSessionStartup } from '#composition/session-runtime.js';
import { openStorage, type Storage } from '#composition/storage.js';
import type { ToolEventMetadata } from '#tools/context.js';
import { builtInAdvancementProviders } from '#composition/advancement-providers.js';

const SYSTEM_MODULE_ID = 'example-fantasy';
const SYSTEM_MODULE_VERSION = '0.2.0';
const SESSION_ID = 'session-1';

const tempDirs: string[] = [];
const openStorages: Storage[] = [];

async function createSessionFixture(
  systemModuleId = SYSTEM_MODULE_ID,
  systemModuleVersion = SYSTEM_MODULE_VERSION
) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-session-runtime-'));
  tempDirs.push(dir);

  const storage = openStorage(path.join(dir, 'codex-dm.sqlite'));
  openStorages.push(storage);

  const campaignId = storage.repos.campaigns.create({
    name: 'Session runtime',
    playMode: 'solo',
    systemModuleId,
    systemModuleVersion
  });
  storage.repos.sessions.ensure({ id: SESSION_ID, campaignId, title: 'Session' });
  const turn = storage.repos.turns.start({ sessionId: SESSION_ID, policyVersionId: 1 });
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

type SessionFixture = Awaited<ReturnType<typeof createSessionFixture>>;

/** Imports a scoped character and a copy pinned to an older module version, both without resources. */
function seedCharactersNeedingReconciliation({
  storage,
  campaignId,
  campaignRuntime
}: SessionFixture) {
  const { characterId } = campaignRuntime.characterService.importLibraryCharacter({
    campaignId,
    templateId: 'apprentice-scout'
  });
  const imported = defined(storage.repos.characters.get(characterId));

  storage.repos.runtimeSubjectResources.deleteBySubject({ kind: 'character', id: characterId });
  storage.repos.characters.upsert({
    ...imported,
    id: 'pc-old',
    systemModuleVersion: '0.1.0'
  });

  return characterId;
}

function listEvents(storage: Storage, kind: string) {
  return storage.eventLog.listRecent(SESSION_ID, 100).filter((event) => event.kind === kind);
}

afterEach(async () => {
  for (const storage of openStorages.splice(0)) {
    storage.db.close();
  }

  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('createSessionRuntime', () => {
  it('saves a checkpoint for the session', async () => {
    const { storage, campaignRuntime } = await createSessionFixture();
    const { saveCheckpoint } = createSessionRuntime(campaignRuntime, {
      sessionId: SESSION_ID,
      getEventMetadata: () => undefined,
      turnContextAvailable: true
    });

    const checkpointId = await saveCheckpoint('camp');
    const latest = defined(storage.eventLog.listRecent(SESSION_ID, 1).at(0), 'latest event');

    expect(checkpointId).toEqual(expect.any(String));
    expect(latest.kind).toBe('checkpoint_saved');
    expect(latest.payload).toEqual({ checkpointId, label: 'camp' });
  });

  it('refuses a checkpoint when the session row is missing', async () => {
    const { campaignRuntime } = await createSessionFixture();
    const { saveCheckpoint } = createSessionRuntime(campaignRuntime, {
      sessionId: 'missing-session',
      getEventMetadata: () => undefined,
      turnContextAvailable: true
    });

    await expect(saveCheckpoint('camp')).rejects.toThrow('Missing session: missing-session');
  });

  it('expires elapsed-time effects only on scoped characters when time advances', async () => {
    // reference-adventure@0.1.0 defines signal_mark, an effect that lasts 30 elapsed minutes.
    const { storage, campaignId, turn, campaignRuntime } = await createSessionFixture(
      'reference-adventure',
      '0.1.0'
    );
    const seedMarkedCharacter = (id: string, systemModuleVersion: string) => {
      storage.repos.characters.upsert({
        id,
        campaignId,
        systemModuleId: 'reference-adventure',
        systemModuleVersion,
        kind: 'player',
        sheetVersion: 1,
        moduleSheet: {}
      });
      campaignRuntime.effectStateService.applyEffect({
        subject: { kind: 'character', id },
        effectId: 'signal_mark',
        reasonCode: 'test_setup'
      });
    };
    const activeEffectCount = (id: string) =>
      storage.repos.runtimeSubjectEffects.listActiveBySubject({ kind: 'character', id }).length;

    seedMarkedCharacter('pc-current', '0.1.0');
    seedMarkedCharacter('pc-old', '0.0.9');

    const { cadenceService } = createSessionRuntime(campaignRuntime, {
      sessionId: SESSION_ID,
      getEventMetadata: () => ({ turnId: turn.id, policyVersionId: 1 }),
      turnContextAvailable: true
    });

    await cadenceService.execute({ kind: 'advance_time', unit: 'minute', amount: 30 });

    expect(activeEffectCount('pc-current')).toBe(0);
    expect(activeEffectCount('pc-old')).toBe(1);
  });
});

describe('runSessionStartup', () => {
  it('indexes rules and reconciles only scoped characters at startup', async () => {
    const fixture = await createSessionFixture();
    const { storage, campaignRuntime } = fixture;
    const characterId = seedCharactersNeedingReconciliation(fixture);
    const runtime = createSessionRuntime(campaignRuntime, {
      sessionId: SESSION_ID,
      getEventMetadata: () => undefined,
      turnContextAvailable: true
    });

    runSessionStartup(runtime);

    const reconciled = listEvents(storage, 'character_state_reconciled');

    expect(
      storage.rules.search('initiative', { packId: campaignRuntime.rulesPack.id })
    ).not.toEqual([]);
    expect(reconciled).toHaveLength(1);
    expect(reconciled[0]?.payload).toEqual(expect.objectContaining({ characterId }));

    runSessionStartup(runtime);

    expect(listEvents(storage, 'character_state_reconciled')).toHaveLength(1);
  });

  it('stamps startup events with the metadata current at append time', async () => {
    const fixture = await createSessionFixture();
    const { storage, turn, campaignRuntime } = fixture;
    let current: ToolEventMetadata | undefined = undefined;
    const runtime = createSessionRuntime(campaignRuntime, {
      sessionId: SESSION_ID,
      getEventMetadata: () => current,
      turnContextAvailable: true
    });

    seedCharactersNeedingReconciliation(fixture);
    current = { turnId: turn.id, policyVersionId: 1 };
    runSessionStartup(runtime);

    const reconciled = defined(
      listEvents(storage, 'character_state_reconciled').at(0),
      'reconciled event'
    );

    expect(reconciled.turnId).toBe(turn.id);
  });

  it('leaves pending narrative influences alone', async () => {
    const { storage, turn, campaignRuntime } = await createSessionFixture();
    const runtime = createSessionRuntime(campaignRuntime, {
      sessionId: SESSION_ID,
      getEventMetadata: () => undefined,
      turnContextAvailable: true
    });
    // A GM response makes the influence finalizable, so a drain at startup would remove it.
    const gmResponseEventId = storage.eventLog.append(
      SESSION_ID,
      'gm_response',
      { text: 'The door creaks open.' },
      'public',
      { turnId: turn.id, policyVersionId: 1 }
    );

    storage.repos.turns.recordGmResponseEventId({ id: turn.id, gmResponseEventId });
    storage.repos.pendingNarrativeInfluences.enqueue({
      explanationRef: 'x',
      turnId: turn.id,
      policyVersionId: 1,
      stateIds: [],
      visibility: 'owner_audit',
      summary: 's'
    });
    runSessionStartup(runtime);

    expect(storage.repos.pendingNarrativeInfluences.listByTurn(turn.id)).toHaveLength(1);
  });
});
