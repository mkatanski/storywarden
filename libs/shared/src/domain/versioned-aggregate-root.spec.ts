import { describe, expect, it, vi } from 'vitest';
import { VersionedAggregateRoot } from './versioned-aggregate-root';

class RoundStarted {
  constructor(readonly round: number) {}
}

class CombatEnded {
  constructor(readonly reason: string) {}
}

class Combat extends VersionedAggregateRoot {
  round = 0;
  ended = false;

  startNextRound(): void {
    if (this.ended) {
      throw new Error('The combat has ended');
    }

    this.apply(new RoundStarted(this.round + 1));
  }

  protected onRoundStarted(event: RoundStarted): void {
    this.round = event.round;
  }

  protected onCombatEnded(): void {
    this.ended = true;
  }
}

describe('VersionedAggregateRoot', () => {
  it('starts at version 0', () => {
    expect(new Combat('session-1').version).toBe(0);
  });

  it('rebuilds its state from its history and takes the position of the last event', () => {
    const combat = new Combat('session-1');

    combat.loadFromHistory([
      { position: 4, event: new RoundStarted(1) },
      { position: 5, event: new RoundStarted(2) }
    ]);

    expect(combat.round).toBe(2);
    expect(combat.version).toBe(5);
    expect(combat.getUncommittedEvents()).toEqual([]);
  });

  it('keeps version 0 for an empty history', () => {
    const combat = new Combat('session-1');

    combat.loadFromHistory([]);

    expect(combat.version).toBe(0);
  });

  it('guards its invariants with the replayed state', () => {
    const combat = new Combat('session-1');

    combat.loadFromHistory([{ position: 1, event: new CombatEnded('surrender') }]);

    expect(() => {
      combat.startNextRound();
    }).toThrow('The combat has ended');
  });

  it('records new events after the history without publishing them or changing the version', () => {
    const combat = new Combat('session-1');
    const publish = vi.fn();
    const publishAll = vi.fn();
    combat.publish = publish;
    combat.publishAll = publishAll;

    combat.loadFromHistory([{ position: 3, event: new RoundStarted(1) }]);
    combat.startNextRound();

    expect(combat.round).toBe(2);
    expect(combat.version).toBe(3);
    expect(combat.getUncommittedEvents()).toEqual([new RoundStarted(2)]);
    expect(publish).not.toHaveBeenCalled();
    expect(publishAll).not.toHaveBeenCalled();
  });
});
