import { type PackScopedRef, ValueObject } from '@storywarden/shared/domain';

/**
 * An entry of the pinned module's pack, named by its kind and id: an item an owned item instance
 * is of, or a power a character prepares. Two refs are the same entry when both match. Events and
 * stored rows hold it as the shared kernel's plain `PackScopedRef` (`toData`).
 */
export class PackRef extends ValueObject<PackScopedRef> {
  private constructor(value: PackScopedRef) {
    super(value);
  }

  static of(ref: PackScopedRef): PackRef {
    return new PackRef({ kind: ref.kind, id: ref.id });
  }

  get kind(): string {
    return this.value.kind;
  }

  get id(): string {
    return this.value.id;
  }

  /** Whether `ref` names the same entry. */
  is(ref: PackScopedRef): boolean {
    return this.equals(PackRef.of(ref));
  }

  toData(): PackScopedRef {
    return { kind: this.value.kind, id: this.value.id };
  }
}
