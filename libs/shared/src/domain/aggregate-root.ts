import { AggregateRoot as CqrsAggregateRoot, type IEvent } from '@nestjs/cqrs';

/**
 * The root of an aggregate, identified by `id`. Its methods guard the aggregate's invariants and
 * record what happened with `apply(event)`, which also calls the matching `protected
 * on<EventName>(event)` method to change the state. `commit()` publishes the recorded events once
 * an event publisher is merged in, after the aggregate was saved. An aggregate that stores its
 * state extends this class; an event-sourced one extends `VersionedAggregateRoot`.
 */
export abstract class AggregateRoot<
  TEvent extends IEvent = IEvent
> extends CqrsAggregateRoot<TEvent> {
  constructor(readonly id: string) {
    super();
  }
}
