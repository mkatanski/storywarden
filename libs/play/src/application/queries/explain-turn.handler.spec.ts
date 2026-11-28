import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import {
  closeLiveSessionContexts,
  openLiveSessionContext
} from '../../testing/live-session-context';
import { ExplainTurnQuery } from './explain-turn.query';

afterEach(closeLiveSessionContexts);

describe('ExplainTurnHandler', () => {
  it('answers null for a session without the turn it names', async () => {
    const { queryBus, session } = await openLiveSessionContext();

    await expect(queryBus.execute(new ExplainTurnQuery(session, 'latest'))).resolves.toBeNull();
  });

  it('fails for a campaign without a row', async () => {
    const { queryBus, session } = await openLiveSessionContext();

    await expect(
      queryBus.execute(new ExplainTurnQuery({ ...session, campaignId: 'missing' }, 'latest'))
    ).rejects.toThrow('Missing campaign: missing');
  });
});
