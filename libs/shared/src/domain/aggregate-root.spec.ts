import { describe, expect, it } from 'vitest';
import { AggregateRoot } from './aggregate-root';

class NoteWritten {
  constructor(readonly text: string) {}
}

class Notebook extends AggregateRoot<NoteWritten> {
  readonly notes: string[] = [];

  write(text: string): void {
    if (text.trim() === '') {
      throw new Error('A note needs text');
    }

    this.apply(new NoteWritten(text));
  }

  protected onNoteWritten(event: NoteWritten): void {
    this.notes.push(event.text);
  }
}

describe('AggregateRoot', () => {
  it('keeps its id', () => {
    expect(new Notebook('notebook-1').id).toBe('notebook-1');
  });

  it('changes state through the on<EventName> method and records the event', () => {
    const notebook = new Notebook('notebook-1');

    notebook.write('Buy rope');

    expect(notebook.notes).toEqual(['Buy rope']);
    expect(notebook.getUncommittedEvents()).toEqual([new NoteWritten('Buy rope')]);
  });

  it('records nothing when a method refuses the change', () => {
    const notebook = new Notebook('notebook-1');

    expect(() => {
      notebook.write(' ');
    }).toThrow('A note needs text');
    expect(notebook.getUncommittedEvents()).toEqual([]);
  });

  it('publishes the recorded events on commit, not before', () => {
    const notebook = new Notebook('notebook-1');
    const published: NoteWritten[][] = [];
    // A merged event publisher replaces publishAll the same way. The aggregate clears the array it
    // passes once the call returns, so keep a copy.
    notebook.publishAll = (events: NoteWritten[]) => {
      published.push([...events]);
    };

    notebook.write('Buy rope');
    expect(published).toEqual([]);

    notebook.commit();

    expect(published).toEqual([[new NoteWritten('Buy rope')]]);
    expect(notebook.getUncommittedEvents()).toEqual([]);
  });
});
