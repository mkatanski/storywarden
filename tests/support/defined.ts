/**
 * Returns `value` narrowed to a non-nullish type, or throws with a readable message. Use it in
 * tests instead of a non-null assertion (`value!`), so a missing value fails at the lookup with
 * a clear error rather than later with a TypeError.
 */
export function defined<T>(value: T | null | undefined, description = 'value'): T {
  if (value === null || value === undefined) {
    throw new Error(`Expected ${description} to be defined`);
  }

  return value;
}
