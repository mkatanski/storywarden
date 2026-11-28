import { ValueObject, type RuntimeSubjectRef } from '@storywarden/shared/domain';

/**
 * A runtime subject: a character or an encounter entity, which holds resources and effects. Two
 * refs name the same subject when their kind and id match.
 */
export class RuntimeSubject extends ValueObject<RuntimeSubjectRef> {
  private constructor(value: RuntimeSubjectRef) {
    super(value);
  }

  static of(ref: RuntimeSubjectRef): RuntimeSubject {
    return new RuntimeSubject({ kind: ref.kind, id: ref.id });
  }

  get isCharacter(): boolean {
    return this.value.kind === 'character';
  }

  /** The subject as messages and keys name it: `kind:id`. */
  get key(): string {
    return `${this.value.kind}:${this.value.id}`;
  }

  /** The ref as results and payloads carry it. */
  toRef(): RuntimeSubjectRef {
    return { kind: this.value.kind, id: this.value.id };
  }
}
