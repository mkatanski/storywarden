import { CqrsModule, EventPublisher, EventsHandler, type IEventHandler } from '@nestjs/cqrs';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { AggregateRoot } from './aggregate-root';

class NoteWrittenEvent {
  constructor(
    readonly notebookId: string,
    readonly text: string
  ) {}
}

class Notebook extends AggregateRoot<NoteWrittenEvent> {
  readonly notes: string[] = [];

  write(text: string): void {
    this.apply(new NoteWrittenEvent(this.id, text));
  }

  protected onNoteWrittenEvent(event: NoteWrittenEvent): void {
    this.notes.push(event.text);
  }
}

@EventsHandler(NoteWrittenEvent)
class NoteWrittenHandler implements IEventHandler<NoteWrittenEvent> {
  readonly handled: NoteWrittenEvent[] = [];

  handle(event: NoteWrittenEvent): void {
    this.handled.push(event);
  }
}

describe('AggregateRoot with the event publisher of CqrsModule', () => {
  it('reaches the event handlers on commit, once the event publisher is merged in', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [CqrsModule.forRoot()],
      providers: [NoteWrittenHandler]
    }).compile();
    // CqrsModule registers the handlers when the application bootstraps.
    await moduleRef.init();

    try {
      const handler = moduleRef.get(NoteWrittenHandler);
      const notebook = moduleRef.get(EventPublisher).mergeObjectContext(new Notebook('notebook-1'));

      notebook.write('Buy rope');

      expect(notebook.notes).toEqual(['Buy rope']);
      expect(handler.handled).toEqual([]);

      notebook.commit();

      expect(handler.handled).toEqual([new NoteWrittenEvent('notebook-1', 'Buy rope')]);
      expect(notebook.getUncommittedEvents()).toEqual([]);
    } finally {
      await moduleRef.close();
    }
  });
});
