import { afterEach, describe, it } from 'vitest';
import { z } from 'zod';
import type { SessionToolRegistry } from '@storywarden/core/mcp';
import { defined, expect } from '@storywarden/shared/testing';
import {
  closeHostConnections,
  openHostConnection,
  type HostConnectionContext
} from '../../testing/host-connection';
import { sessionEvents } from '../../testing/session-records';

afterEach(closeHostConnections);

const characterTools = [
  'list_campaign_characters',
  'list_character_templates',
  'import_character',
  'start_character_draft',
  'answer_character_draft'
];

const imported = z.object({ characterId: z.string() });
const openedSession = z.object({ session: z.object({ id: z.string() }) });

/** A connection that chose a new `example-fantasy` campaign. */
async function openWithCampaign(): Promise<HostConnectionContext> {
  const context = await openHostConnection();
  await context.tools.execute('create_campaign', {
    systemId: 'example-fantasy',
    systemVersion: '0.2.0',
    name: 'Ashfall',
    playMode: 'solo'
  });

  return context;
}

function inputFor(name: string) {
  switch (name) {
    case 'import_character':
      return { templateId: 'apprentice-scout' };
    case 'answer_character_draft':
      return { answer: 'scout' };
    default:
      return {};
  }
}

function listCharacters(tools: SessionToolRegistry) {
  return tools.execute('list_campaign_characters', {});
}

describe('HostCharacterTools', () => {
  it.each(characterTools)(
    '%s needs a chosen campaign, and names the tools that choose one',
    async (name) => {
      const { tools } = await openHostConnection();

      await expect(tools.execute(name, inputFor(name))).rejects.toThrow(
        'No campaign is chosen: call create_campaign or choose_campaign first (see list_campaigns).'
      );
    }
  );

  it("lists the campaign's templates and imports one, before the first session with no event", async () => {
    const { tools, storage } = await openWithCampaign();

    await expect(tools.execute('list_character_templates', {})).resolves.toEqual({
      templates: [
        {
          id: 'apprentice-scout',
          source: 'bundled',
          displayName: 'Tamsin Vale',
          summary: expect.any(Array)
        }
      ],
      unreadable: []
    });
    const { characterId } = imported.parse(
      await tools.execute('import_character', { templateId: 'apprentice-scout' })
    );

    await expect(listCharacters(tools)).resolves.toEqual({
      characters: [
        expect.objectContaining({
          id: characterId,
          displayName: 'Tamsin Vale',
          sourceLibraryId: 'apprentice-scout'
        })
      ]
    });
    expect(storage.db.prepare('SELECT COUNT(*) AS count FROM event_log').get()).toEqual({
      count: 0
    });
  });

  it('runs a write in an open session as an external GM write: in an implicit turn its events carry', async () => {
    const { tools, storage } = await openWithCampaign();
    await tools.execute('import_character', { templateId: 'apprentice-scout' });
    const { session } = openedSession.parse(await tools.execute('open_session', {}));

    const { characterId } = imported.parse(
      await tools.execute('import_character', { templateId: 'apprentice-scout' })
    );

    const events = sessionEvents(storage, session.id);
    const turnId = defined(events[0]?.turnId, 'the implicit turn');
    expect(events.map(({ kind, turnId: eventTurn }) => [kind, eventTurn])).toEqual([
      ['implicit_turn_opened', turnId],
      ['character_imported', turnId],
      ['character_state_reconciled', turnId]
    ]);
    expect(events[0]?.payload).toEqual({ tool: 'import_character' });
    expect(events[1]?.payload).toEqual({ characterId, templateId: 'apprentice-scout' });
  });

  it('names list_character_templates when no template has the id', async () => {
    const { tools } = await openWithCampaign();

    await expect(tools.execute('import_character', { templateId: 'nobody' })).rejects.toThrow(
      'Character template not found: nobody (checked system templates and data library); see list_character_templates.'
    );
  });

  it("steps a draft through the module's creation steps to a new character", async () => {
    const { tools } = await openWithCampaign();

    await expect(tools.execute('start_character_draft', {})).resolves.toEqual({
      draft: {
        draftId: expect.any(String),
        currentStepId: 'archetype',
        nextPrompt: 'Ask the player what kind of wanderer or hero they want to be.',
        options: [
          { id: 'scout', label: 'Scout' },
          { id: 'hedge-mage', label: 'Hedge Mage' }
        ]
      }
    });
    // A wrong option names the ones the step takes.
    await expect(tools.execute('answer_character_draft', { answer: 'warrior' })).rejects.toThrow(
      'Unknown option "warrior" for step "archetype"; choose one of: scout, hedge-mage'
    );
    await expect(tools.execute('get_play_status', {})).resolves.toMatchObject({
      characterDraft: { currentStepId: 'archetype' }
    });
    await expect(tools.execute('answer_character_draft', { answer: 'scout' })).resolves.toEqual({
      status: 'continued',
      draft: expect.objectContaining({ currentStepId: 'origin', options: [] }),
      characterId: null
    });

    const completed = z
      .object({ status: z.literal('completed'), characterId: z.string(), draft: z.null() })
      .parse(await tools.execute('answer_character_draft', { answer: 'Border watch' }));

    await expect(listCharacters(tools)).resolves.toEqual({
      characters: [expect.objectContaining({ id: completed.characterId, kind: 'player' })]
    });
    await expect(tools.execute('get_play_status', {})).resolves.toMatchObject({
      characterDraft: null
    });
  });

  it('refuses an answer while no draft is in progress, naming start_character_draft', async () => {
    const { tools } = await openWithCampaign();

    await expect(tools.execute('answer_character_draft', { answer: 'scout' })).rejects.toThrow(
      'No character draft is in progress: call start_character_draft first.'
    );
  });
});
