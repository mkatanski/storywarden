import { ValueObject } from '@storywarden/shared/domain';
import type { NarrativeRef, NarrativeRefKind } from '../narrative.types';

/**
 * A typed ref: a pointer at a character, an NPC, a location or the campaign itself, which a
 * narrative state names as its source, target or subject. A kind's definition says which ref
 * kinds each role takes, and a state stores its refs as a kind column and an id column.
 */
export class TypedRef extends ValueObject<NarrativeRef> {
  private constructor(ref: NarrativeRef) {
    super(ref);
  }

  static of(ref: NarrativeRef): TypedRef {
    return new TypedRef({ ...ref });
  }

  get kind(): NarrativeRefKind {
    return this.value.kind;
  }

  get id(): string {
    return this.value.id;
  }

  isOneOf(kinds: readonly NarrativeRefKind[]): boolean {
    return kinds.includes(this.value.kind);
  }

  /** Orders refs by kind, then by id: the order a non-directional relationship stores them in. */
  compare(other: TypedRef): number {
    return this.kind.localeCompare(other.kind) || this.id.localeCompare(other.id);
  }

  /** Whether a state's kind and id columns name this ref. */
  isStoredAs(kind: string | null, id: string | null): boolean {
    return kind === this.kind && id === this.id;
  }
}
