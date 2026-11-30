import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { z } from 'zod';
import { expect } from '@storywarden/shared/testing';
import {
  closeHostConnections,
  openHostConnection,
  openPlayingHostConnection,
  type PlayingHostConnection
} from '../../testing/host-connection';
import { sessionEvents } from '../../testing/session-records';

afterEach(closeHostConnections);

const draftBrief = z.object({
  instructions: z.string(),
  draftSchema: z.looseObject({ properties: z.record(z.string(), z.unknown()) })
});

const THEME = 'a lighthouse that remembers ships';

function draftedEvents({ storage, session }: PlayingHostConnection) {
  return sessionEvents(storage, session.sessionId).filter(
    (event) => event.kind === 'campaign_drafted'
  );
}

describe('HostCampaignDraftTools', () => {
  it("hands the model the brief of a draft on the theme, in the campaign's play mode, and writes nothing", async () => {
    const context = await openPlayingHostConnection();

    const brief = draftBrief.parse(
      await context.tools.execute('get_campaign_draft_brief', { theme: ` ${THEME} ` })
    );

    expect(brief.instructions).toContain(`Theme: ${THEME}`);
    expect(brief.instructions).toContain('Match the requested play mode: solo.');
    expect(Object.keys(brief.draftSchema.properties)).toEqual(['title', 'synopsis']);
    expect(sessionEvents(context.storage, context.session.sessionId)).toEqual([]);
  });

  it("takes the model's draft back: writes it to the campaign's folder and canon, and logs it in the session", async () => {
    const context = await openPlayingHostConnection();

    const submitted = await context.tools.execute('submit_campaign_draft', {
      theme: THEME,
      draft: { title: 'The Keeper of Wrecks', synopsis: 'A lighthouse calls back the drowned.' }
    });

    const draftFile = path.join(
      context.storage.dataDir,
      'campaigns',
      context.campaignId,
      'the-keeper-of-wrecks',
      'campaign.md'
    );
    expect(submitted).toEqual({
      title: 'The Keeper of Wrecks',
      slug: 'the-keeper-of-wrecks',
      files: [draftFile],
      canonPromoted: true,
      canonEntryId: expect.any(String)
    });
    await expect(fs.readFile(draftFile, 'utf8')).resolves.toContain('# The Keeper of Wrecks');
    expect(draftedEvents(context)).toEqual([
      expect.objectContaining({ payload: expect.objectContaining({ theme: THEME }) })
    ]);
  });

  it('refuses a draft that does not match the schema with the reasons the model needs, and writes nothing', async () => {
    const context = await openPlayingHostConnection();
    const campaignDir = path.join(context.storage.dataDir, 'campaigns', context.campaignId);
    const filesBefore = await fs.readdir(campaignDir, { recursive: true });

    const submitted = context.tools.execute('submit_campaign_draft', {
      theme: THEME,
      draft: { title: '   ', tagline: 'No synopsis.' }
    });

    await expect(submitted).rejects.toThrow(
      "The draft does not match the brief's draftSchema:\nmust not be blank at title\n"
    );
    await expect(submitted).rejects.toThrow(/at synopsis\nCorrect it and submit it again\.$/);
    expect(draftedEvents(context)).toEqual([]);
    await expect(fs.readdir(campaignDir, { recursive: true })).resolves.toEqual(filesBefore);
  });

  it('needs an open session, since the submission is logged in it', async () => {
    const { tools } = await openHostConnection();

    await expect(tools.execute('get_campaign_draft_brief', { theme: THEME })).rejects.toThrow(
      'No session is open: call open_session first.'
    );
    await expect(
      tools.execute('submit_campaign_draft', { theme: THEME, draft: {} })
    ).rejects.toThrow('No session is open: call open_session first.');
  });
});
