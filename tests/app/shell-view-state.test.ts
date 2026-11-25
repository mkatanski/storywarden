import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createCliShell } from '../../src/app/shell.js';
import { promiseTry } from '../../src/core/promise-try.js';

const IDLE_COMMANDS = [
  'systems',
  'campaign list',
  'campaign create',
  'campaign resume',
  'debug-chat',
  'quit'
].sort();
const CREATE_SYSTEM_COMMANDS = ['systems', 'quit'].sort();
const CREATE_NAME_COMMANDS = ['quit'].sort();
const CREATE_PLAY_MODE_COMMANDS = ['quit'].sort();
const CREATE_CHARACTER_COMMANDS = [
  'character create',
  'character import',
  'character choose',
  'quit'
].sort();
const SESSION_COMMANDS = [
  'systems',
  'campaign status',
  'campaign end-session',
  'campaign draft',
  'character list',
  'character import',
  'character create',
  'character choose',
  'character export',
  'character reload',
  'rules',
  'checkpoint',
  'policy show',
  'policy diff',
  'policy set',
  'policy activate',
  'audit',
  'explain-turn',
  'debug-chat',
  'quit'
].sort();

function assertValidSuggestions(
  entries: Array<{ name: string; summary: string; argsHint?: string }>
) {
  for (const entry of entries) {
    expect(typeof entry.name).toBe('string');
    expect(typeof entry.summary).toBe('string');

    if (entry.argsHint !== undefined) {
      expect(typeof entry.argsHint).toBe('string');
    }
  }
}

const tempDirs: string[] = [];

async function createTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-shell-view-state-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('createCliShell getState()', () => {
  it('reports phase transitions through onboarding, into session, and back to idle', async () => {
    const dataDir = await createTempDir();
    const shell = createCliShell(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused'),
        runLifecycleNarration: (_input, context) =>
          promiseTry(() =>
            context.lifecycleKind === 'session_wrap_up'
              ? 'Wrap-up: The camp settles.'
              : `Opening: ${String(context.openingKind)}`
          )
      }
    );

    const getState = () => shell.getState();

    // 1. initial state
    expect(getState().phase).toBe('idle');
    expect(getState().activeCampaign).toBeUndefined();
    expect(getState().activeSession).toBeUndefined();
    expect(getState().systemModule).toBeUndefined();
    expect(getState().playMode).toBeUndefined();
    {
      const suggestions = shell.getAvailableCommands();
      expect(suggestions.map((c) => c.name).sort()).toEqual(IDLE_COMMANDS);
      assertValidSuggestions(suggestions);
    }

    // 2. /campaign create -> campaign_create:system
    await shell.handleInput('/campaign create');
    expect(getState().phase).toBe('campaign_create:system');
    {
      const suggestions = shell.getAvailableCommands();
      expect(suggestions.map((c) => c.name).sort()).toEqual(CREATE_SYSTEM_COMMANDS);
      assertValidSuggestions(suggestions);
    }

    // 3. pick a system -> campaign_create:name
    await shell.handleInput('example-fantasy@0.2.0');
    expect(getState().phase).toBe('campaign_create:name');
    expect(getState().systemModule).toEqual({ id: 'example-fantasy', version: '0.2.0' });
    {
      const suggestions = shell.getAvailableCommands();
      expect(suggestions.map((c) => c.name).sort()).toEqual(CREATE_NAME_COMMANDS);
      assertValidSuggestions(suggestions);
    }

    // 4. name the campaign -> campaign_create:play_mode
    await shell.handleInput('Misty Vale');
    expect(getState().phase).toBe('campaign_create:play_mode');
    {
      const suggestions = shell.getAvailableCommands();
      expect(suggestions.map((c) => c.name).sort()).toEqual(CREATE_PLAY_MODE_COMMANDS);
      assertValidSuggestions(suggestions);
    }

    // 5. pick play mode -> campaign_create:character, activeCampaign populated
    await shell.handleInput('mixed');
    const afterPlayMode = getState();
    expect(afterPlayMode.phase).toBe('campaign_create:character');
    expect(afterPlayMode.playMode).toBe('mixed');
    expect(afterPlayMode.activeCampaign).toBeDefined();
    expect(afterPlayMode.activeCampaign?.name).toBe('Misty Vale');
    expect(typeof afterPlayMode.activeCampaign?.id).toBe('string');
    {
      const suggestions = shell.getAvailableCommands();
      expect(suggestions.map((c) => c.name).sort()).toEqual(CREATE_CHARACTER_COMMANDS);
      assertValidSuggestions(suggestions);
    }

    // 6. import a character -> session phase, activeSession populated
    await shell.handleInput('/character import apprentice-scout');
    const afterImport = getState();
    expect(afterImport.phase).toBe('session');
    expect(afterImport.activeCampaign?.name).toBe('Misty Vale');
    expect(afterImport.systemModule).toEqual({ id: 'example-fantasy', version: '0.2.0' });
    expect(afterImport.playMode).toBe('mixed');
    expect(afterImport.activeSession).toBeDefined();
    expect(typeof afterImport.activeSession?.id).toBe('string');
    expect(typeof afterImport.activeSession?.title).toBe('string');
    {
      const suggestions = shell.getAvailableCommands();
      expect(suggestions.map((c) => c.name).sort()).toEqual(SESSION_COMMANDS);
      assertValidSuggestions(suggestions);
    }

    // 7. end the session -> idle, activeSession cleared
    await shell.handleInput('/campaign end-session');
    const afterEnd = getState();
    expect(afterEnd.phase).toBe('idle');
    expect(afterEnd.activeSession).toBeUndefined();
    {
      const suggestions = shell.getAvailableCommands();
      expect(suggestions.map((c) => c.name).sort()).toEqual(IDLE_COMMANDS);
      assertValidSuggestions(suggestions);
    }
  });
});

describe('createCliShell dispose()', () => {
  it('closes the sqlite handle so subsequent DB-backed commands reject', async () => {
    const dataDir = await createTempDir();
    const shell = createCliShell({
      OPENAI_API_KEY: 'test-key',
      CODEX_DM_DATA_DIR: dataDir
    });

    shell.dispose();

    await expect(shell.handleInput('/campaign list')).rejects.toThrow();
  });

  it('is idempotent when called multiple times', async () => {
    const dataDir = await createTempDir();
    const shell = createCliShell({
      OPENAI_API_KEY: 'test-key',
      CODEX_DM_DATA_DIR: dataDir
    });

    shell.dispose();

    expect(() => {
      shell.dispose();
    }).not.toThrow();
  });
});
