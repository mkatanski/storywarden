import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import {
  closeLiveSessionContexts,
  openLiveSessionContext
} from '../../testing/live-session-context';
import { NarrateOpeningCommand } from '../commands/narrate-opening.command';
import { GetOpeningKindQuery } from './get-opening-kind.query';

afterEach(closeLiveSessionContexts);

describe('GetOpeningKindHandler', () => {
  it('answers new_session until an opening of the session completes, then resume', async () => {
    const { commandBus, queryBus, session, scripted } = await openLiveSessionContext();
    const openingKind = () => queryBus.execute(new GetOpeningKindQuery(session));

    await expect(openingKind()).resolves.toBe('new_session');

    scripted.queueRuns(() => {
      throw new Error('The GM is silent.');
    });
    await expect(
      commandBus.execute(new NarrateOpeningCommand(session, 'new_session'))
    ).rejects.toThrow('The GM is silent.');
    await expect(openingKind()).resolves.toBe('new_session');

    scripted.queueRuns({ inputIncludes: ['Lifecycle kind: session_opening'], reply: 'Dawn.' });
    await commandBus.execute(new NarrateOpeningCommand(session, 'new_session'));
    await expect(openingKind()).resolves.toBe('resume');
  });
});
