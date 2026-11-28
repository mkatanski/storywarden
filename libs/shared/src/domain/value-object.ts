/**
 * A value without identity: two value objects are equal when they are instances of the same class
 * and hold equal values, compared by structure. A subclass validates its value in its constructor
 * and exposes it through read-only accessors.
 */
export abstract class ValueObject<TValue> {
  /** The value, frozen at its top level. */
  protected readonly value: Readonly<TValue>;

  constructor(value: TValue) {
    this.value = Object.freeze(value);
  }

  equals(other: ValueObject<TValue>): boolean {
    return other.constructor === this.constructor && valuesEqual(this.value, other.value);
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') {
    return false;
  }

  const prototype: unknown = Object.getPrototypeOf(value);

  return prototype === Object.prototype || prototype === null;
}

/** Compares primitives, arrays, plain objects and value objects by what they hold. */
function valuesEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) {
    return true;
  }

  if (left instanceof ValueObject && right instanceof ValueObject) {
    return left.equals(right);
  }

  if (Array.isArray(left) && Array.isArray(right)) {
    return (
      left.length === right.length && left.every((item, index) => valuesEqual(item, right[index]))
    );
  }

  if (isPlainObject(left) && isPlainObject(right)) {
    const keys = Object.keys(left);

    return (
      keys.length === Object.keys(right).length &&
      keys.every((key) => Object.hasOwn(right, key) && valuesEqual(left[key], right[key]))
    );
  }

  return false;
}
