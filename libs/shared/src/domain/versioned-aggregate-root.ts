import type { IEvent } from '@nestjs/cqrs';
import { AggregateRoot } from './aggregate-root';

/** An event read back from an aggregate's stream, with its place in that stream. */
export interface RecordedEvent<TEvent extends IEvent = IEvent> {
  /** The event's position in the stream, counted from 1. */
  readonly position: number;
  readonly event: TEvent;
}

/**
 * The root of an event-sourced aggregate, whose stream of events is its state. It rebuilds the
 * state by replaying the stream, and its version is the position of the last event it replayed,
 * so saving appends its uncommitted events right after that position. `apply` never publishes
 * (`autoCommit` stays off): the repository saves the events first, and `commit()` publishes them.
 * It takes any event: its `loadFromHistory` reads recorded events where the base class reads bare
 * ones, and TypeScript accepts that override only for the base event type.
 */
export abstract class VersionedAggregateRoot extends AggregateRoot {
  #version = 0;

  /** The position of the last event replayed into this instance; 0 for a new aggregate. */
  get version(): number {
    return this.#version;
  }

  /**
   * Replays `history`, in order, through the `on<EventName>` methods without recording or
   * publishing it, and takes the position of its last event as the version.
   */
  override loadFromHistory(history: RecordedEvent[]): void {
    super.loadFromHistory(history.map(({ event }) => event));

    const last = history.at(-1);

    if (last !== undefined) {
      this.#version = last.position;
    }
  }
}
