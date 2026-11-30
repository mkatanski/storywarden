import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import type { SessionContext } from '@storywarden/shared/domain';
import {
  AnswerCreationStepCommand,
  CreateCharacterCommand,
  ExportCharacterCommand,
  ImportCharacterCommand,
  ListCharactersQuery,
  ReconcileCharactersCommand,
  ReloadCharacterCommand,
  StartCharacterDraftCommand,
  type CharacterCreationDraft
} from '@storywarden/characters';
import { charactersCampaign, charactersSession } from '@storywarden/characters/testing';
import { seedCampaign, seedSession } from '@storywarden/core/testing';
import { BuiltInAdvancementProviders } from '../../infrastructure/built-in-advancement-providers';
import { loadSystemModule } from '../../infrastructure/system-module.loader';
import { RegistryCharacterRulesLookups } from '../../infrastructure/system-sources/registry-character-rules-lookups';
import { closeCharactersModules, openCharactersModule } from '../../testing/characters-module';
import { builtInAdvancementProviders, createGameSystemRegistry } from '../../testing/providers';

const tempDirs: string[] = [];

afterEach(async () => {
  await closeCharactersModules();

  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

type EventRow = { kind: string; payload: unknown; visibility: string };

/**
 * The character commands on `CharactersModule` over `example-fantasy@0.2.0` (its `stamina`
 * resource starts at 6 of 6), a campaign pinned to it, and a session of the campaign; `events()`
 * reads the session's event log in the order it was written.
 */
async function openCharacterCommands() {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'storywarden-character-commands-'));
  tempDirs.push(dataDir);
  const system = loadSystemModule(
    new URL('../../../../../systems/example-fantasy/0.2.0/', import.meta.url),
    builtInAdvancementProviders
  );
  const fixture = await openCharactersModule({ dataDir, system });
  const campaignId = seedCampaign(fixture.db, {
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0'
  });
  const campaign = charactersCampaign(campaignId);
  const session: SessionContext = charactersSession(
    campaign,
    seedSession(fixture.db, { id: 'session_1', campaignId, title: 'Session' })
  );
  const events = (): EventRow[] =>
    (
      fixture.db
        .prepare('SELECT kind, payload_json, visibility FROM event_log ORDER BY id')
        .all() as { kind: string; payload_json: string; visibility: string }[]
    ).map((row) => ({
      kind: row.kind,
      payload: JSON.parse(row.payload_json) as unknown,
      visibility: row.visibility
    }));
  const countCharacters = () =>
    (
      fixture.db.prepare('SELECT COUNT(*) AS count FROM runtime_characters').get() as {
        count: number;
      }
    ).count;
  const publishedNames = () => fixture.published.map((event) => event.constructor.name);

  return { ...fixture, campaign, session, events, countCharacters, publishedNames };
}

const initializedStamina = {
  trigger: 'imported',
  initializedResources: ['stamina'],
  clampedResources: [],
  maxValueChangedResources: [],
  visibilityChangedResources: []
};

describe('character commands', () => {
  it('imports a template in one transaction with its audit entries, then publishes its events', async () => {
    const { commandBus, session, events, published, publishedNames } =
      await openCharacterCommands();

    const { characterId } = await commandBus.execute(
      new ImportCharacterCommand(session, session, 'apprentice-scout')
    );

    expect(events()).toEqual([
      {
        kind: 'character_imported',
        payload: { characterId, templateId: 'apprentice-scout' },
        visibility: 'public'
      },
      {
        kind: 'character_state_reconciled',
        payload: { characterId, ...initializedStamina },
        visibility: 'public'
      }
    ]);
    expect(publishedNames()).toEqual([
      'CharacterCreatedEvent',
      'ResourceReconciledEvent',
      'CharacterStateReconciledEvent'
    ]);
    expect(published[0]).toEqual(
      expect.objectContaining({
        characterId,
        origin: 'imported',
        sourceLibraryId: 'apprentice-scout'
      })
    );
  });

  it('refuses a template the module does not ship, and writes and publishes nothing', async () => {
    const { commandBus, session, events, countCharacters, published } =
      await openCharacterCommands();

    await expect(
      commandBus.execute(new ImportCharacterCommand(session, session, 'missing-template'))
    ).rejects.toThrow(/missing-template/);

    expect(countCharacters()).toBe(0);
    expect(events()).toEqual([]);
    expect(published).toEqual([]);
  });

  it("logs a player's export and reload, but not the GM's, and publishes the reload", async () => {
    const { commandBus, session, events, published, publishedNames } =
      await openCharacterCommands();
    const { characterId } = await commandBus.execute(
      new ImportCharacterCommand(session, null, 'apprentice-scout')
    );
    published.splice(0);

    const { filePath } = await commandBus.execute(
      new ExportCharacterCommand(session, session, characterId, 'player')
    );
    await commandBus.execute(new ExportCharacterCommand(session, session, characterId, 'gm'));
    await commandBus.execute(new ReloadCharacterCommand(session, session, characterId, 'player'));
    await commandBus.execute(new ReloadCharacterCommand(session, session, characterId, 'gm'));

    const unchanged = {
      characterId,
      trigger: 'reloaded',
      initializedResources: [],
      clampedResources: [],
      maxValueChangedResources: [],
      visibilityChangedResources: []
    };
    expect(events()).toEqual([
      { kind: 'character_exported', payload: { characterId, filePath }, visibility: 'public' },
      { kind: 'character_reloaded', payload: { characterId }, visibility: 'public' },
      { kind: 'character_state_reconciled', payload: unchanged, visibility: 'public' },
      { kind: 'character_state_reconciled', payload: unchanged, visibility: 'public' }
    ]);
    expect(publishedNames()).toEqual([
      'CharacterSheetReloadedEvent',
      'OwnedCollectionReconciledEvent',
      'ResourceReconciledEvent',
      'CharacterStateReconciledEvent',
      'CharacterSheetReloadedEvent',
      'OwnedCollectionReconciledEvent',
      'ResourceReconciledEvent',
      'CharacterStateReconciledEvent'
    ]);
  });

  it("logs a player's export and reload in the turn in progress", async () => {
    const { commandBus, db, campaign, session } = await openCharacterCommands();
    const { characterId } = await commandBus.execute(
      new ImportCharacterCommand(campaign, null, 'apprentice-scout')
    );
    db.prepare(
      `INSERT INTO turns (id, session_id, sequence, policy_version_id, status)
       VALUES ('turn_1', ?, 1, 1, 'in_progress')`
    ).run(session.sessionId);
    const inTurn = charactersSession(campaign, session.sessionId, {
      turnId: 'turn_1',
      policyVersionId: 1
    });

    await commandBus.execute(new ExportCharacterCommand(campaign, inTurn, characterId, 'player'));
    await commandBus.execute(new ReloadCharacterCommand(campaign, inTurn, characterId, 'player'));

    expect(
      db.prepare('SELECT kind, turn_id, policy_version_id FROM event_log ORDER BY id').all()
    ).toEqual([
      { kind: 'character_exported', turn_id: 'turn_1', policy_version_id: 1 },
      { kind: 'character_reloaded', turn_id: 'turn_1', policy_version_id: 1 },
      { kind: 'character_state_reconciled', turn_id: 'turn_1', policy_version_id: 1 }
    ]);
  });

  it('refuses a character outside the campaign, and writes and publishes nothing', async () => {
    const { commandBus, session, events, published } = await openCharacterCommands();

    await expect(
      commandBus.execute(new ExportCharacterCommand(session, session, 'pc_missing', 'player'))
    ).rejects.toThrow('Character not found: pc_missing');
    await expect(
      commandBus.execute(new ReloadCharacterCommand(session, session, 'pc_missing', 'player'))
    ).rejects.toThrow('Character not found: pc_missing');

    expect(events()).toEqual([]);
    expect(published).toEqual([]);
  });

  it('logs a draft start, then the character a completed draft creates', async () => {
    const { commandBus, queryBus, session, events, publishedNames } = await openCharacterCommands();

    const draft = await commandBus.execute(
      new StartCharacterDraftCommand(session, session, 'a road scout', undefined)
    );
    const afterArchetype: CharacterCreationDraft = await commandBus.execute(
      new AnswerCreationStepCommand(session, draft, 'archetype', 'scout')
    );
    const finished: CharacterCreationDraft = await commandBus.execute(
      new AnswerCreationStepCommand(session, afterArchetype, 'origin', 'River watch')
    );
    const { characterId } = await commandBus.execute(
      new CreateCharacterCommand(session, session, finished)
    );

    expect(finished.currentStepId).toBeNull();
    expect(events().map(({ kind }) => kind)).toEqual([
      'character_creation_started',
      'character_created',
      'character_state_reconciled'
    ]);
    expect(events()[0]?.payload).toEqual({ currentStepId: 'archetype', draftId: draft.draftId });
    expect(events()[1]?.payload).toEqual({ characterId, draftId: draft.draftId });
    expect(publishedNames()[0]).toBe('CharacterCreatedEvent');
    expect(await queryBus.execute(new ListCharactersQuery(session, 'playable'))).toEqual([
      expect.objectContaining({ id: characterId })
    ]);
  });

  it('rebuilds a stale derived state at startup through the character, and publishes its event', async () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'storywarden-character-commands-'));
    tempDirs.push(dataDir);
    const system = loadSystemModule(
      new URL('../../../../../systems/srd5e-basic/1.0.0/', import.meta.url),
      builtInAdvancementProviders
    );
    const { db, commandBus, published } = await openCharactersModule({
      dataDir,
      system,
      rulesLookups: new RegistryCharacterRulesLookups(
        createGameSystemRegistry(),
        new BuiltInAdvancementProviders()
      )
    });
    const campaignId = seedCampaign(db, {
      name: 'Briarbridge',
      playMode: 'solo',
      systemModuleId: 'srd5e-basic',
      systemModuleVersion: '1.0.0'
    });
    const session = charactersSession(
      charactersCampaign(campaignId, {
        system: { systemModuleId: 'srd5e-basic', systemModuleVersion: '1.0.0' }
      }),
      seedSession(db, { id: 'session_1', campaignId, title: 'Session' })
    );
    const { characterId } = await commandBus.execute(
      new ImportCharacterCommand(session, null, 'briarbridge-cleric')
    );
    const storedCache = () =>
      (
        db
          .prepare('SELECT derived_cache_json FROM runtime_characters WHERE id = ?')
          .get(characterId) as { derived_cache_json: string }
      ).derived_cache_json;
    const countDocuments = () =>
      (
        db.prepare('SELECT COUNT(*) AS count FROM character_derived_state_documents').get() as {
          count: number;
        }
      ).count;
    const importedCache = storedCache();
    db.prepare('DELETE FROM character_derived_state_documents').run();
    db.prepare("UPDATE runtime_characters SET derived_cache_json = '{}' WHERE id = ?").run(
      characterId
    );
    published.splice(0);

    await commandBus.execute(new ReconcileCharactersCommand(session));

    expect(storedCache()).toBe(importedCache);
    expect(countDocuments()).toBe(1);
    expect(published.map((event) => event.constructor.name)).toEqual([
      'CharacterDerivedCacheRefreshedEvent',
      ...published.slice(1, -1).map(() => 'ResourceReconciledEvent'),
      'CharacterStateReconciledEvent'
    ]);
    expect(published[0]).toEqual(expect.objectContaining({ characterId }));
  });

  it('logs only the startup reconciliations that changed something', async () => {
    const { commandBus, session, events, db, publishedNames } = await openCharacterCommands();
    const first = await commandBus.execute(
      new ImportCharacterCommand(session, null, 'apprentice-scout')
    );
    const second = await commandBus.execute(
      new ImportCharacterCommand(session, null, 'apprentice-scout')
    );
    db.prepare(
      'DELETE FROM runtime_subject_resource_states WHERE subject_kind = ? AND subject_id = ?'
    ).run('character', second.characterId);

    await commandBus.execute(new ReconcileCharactersCommand(session));

    expect(events()).toEqual([
      {
        kind: 'character_state_reconciled',
        payload: { characterId: second.characterId, ...initializedStamina, trigger: 'startup' },
        visibility: 'public'
      }
    ]);
    expect(events().map(({ payload }) => payload)).not.toContainEqual(
      expect.objectContaining({ characterId: first.characterId })
    );
    expect(publishedNames().slice(-4)).toEqual([
      'ResourceReconciledEvent',
      'CharacterStateReconciledEvent',
      'ResourceReconciledEvent',
      'CharacterStateReconciledEvent'
    ]);
  });
});
