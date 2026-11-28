import { afterEach, describe, it, vi } from 'vitest';
import type { SessionContext, TurnMetadata } from '@storywarden/shared/domain';
import { expect } from '@storywarden/shared/testing';
import { closeRules, openRules } from '../../testing/rules-fixture';
import { LookUpRulesCommand } from './look-up-rules.command';
import { LookUpRulesHandler } from './look-up-rules.handler';

afterEach(closeRules);

/** The pack of the module the static system source serves by default, which the session pins. */
const packId = 'example-fantasy@0.2.0';

const session: SessionContext = {
  campaignId: 'campaign-1',
  system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' },
  sessionId: 'session-1'
};

describe('LookUpRulesHandler', () => {
  it('scopes lookups to the pinned pack, keeps the best five hits and logs rules_lookup', async () => {
    const hits = Array.from({ length: 7 }, (_, index) => ({
      packId,
      sectionId: `section-${String(index)}`,
      title: `Section ${String(index)}`,
      text: 'Rules text.'
    }));
    const { commandBus, eventLog, rules } = await openRules();
    const search = vi.spyOn(rules, 'search').mockReturnValue(hits);

    await expect(commandBus.execute(new LookUpRulesCommand(session, 'grapple'))).resolves.toEqual(
      hits.slice(0, 5)
    );
    expect(search).toHaveBeenCalledWith({ packId, term: 'grapple' });
    expect(eventLog.events).toEqual([
      {
        sessionId: 'session-1',
        kind: 'rules_lookup',
        payload: { query: 'grapple' },
        visibility: 'public',
        metadata: undefined
      }
    ]);
  });

  it('logs the lookup in the turn in progress', async () => {
    const { moduleRef, eventLog } = await openRules();
    const turn = { turnId: 'turn-1', policyVersionId: 2 };

    await moduleRef
      .get(LookUpRulesHandler)
      .execute(new LookUpRulesCommand({ ...session, turn }, 'initiative'));

    expect(eventLog.events).toEqual([
      expect.objectContaining({ kind: 'rules_lookup', metadata: turn })
    ]);
  });

  it('never returns sections of another pack', async () => {
    const { commandBus, rules } = await openRules();
    rules.indexPack({
      id: packId,
      system: 'example-fantasy',
      version: '0.2.0',
      sections: [{ id: 'combat', title: 'Combat Rules', text: 'Use focus to hold the line.' }]
    });
    rules.indexPack({
      id: 'other@0.1.0',
      system: 'other',
      version: '0.1.0',
      sections: [{ id: 'magic', title: 'Magic Rules', text: 'Use focus to shape a spell.' }]
    });

    await expect(commandBus.execute(new LookUpRulesCommand(session, 'focus'))).resolves.toEqual([
      expect.objectContaining({ packId, sectionId: 'combat' })
    ]);
    await expect(commandBus.execute(new LookUpRulesCommand(session, 'spell'))).resolves.toEqual([]);
  });

  it('logs nothing and never reads the turn when the search fails', async () => {
    const { commandBus, eventLog, rules } = await openRules();
    vi.spyOn(rules, 'search').mockImplementation(() => {
      throw new Error('no such table: rules_sections_fts');
    });
    const readTurn = vi.fn<() => TurnMetadata | undefined>();
    const sessionReadingTurn: SessionContext = {
      ...session,
      get turn() {
        return readTurn();
      }
    };

    await expect(
      commandBus.execute(new LookUpRulesCommand(sessionReadingTurn, 'grapple'))
    ).rejects.toThrow('no such table: rules_sections_fts');
    expect(eventLog.events).toEqual([]);
    expect(readTurn).not.toHaveBeenCalled();
  });
});
