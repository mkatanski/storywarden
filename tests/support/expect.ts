import { expect as vitestExpect } from 'vitest';

/**
 * Vitest types its asymmetric matchers (`expect.any(String)`, `expect.objectContaining(...)`, ...)
 * as `any`. Typed linting then reports every matcher placed inside an expected object as an
 * unsafe `any` assignment.
 *
 * These signatures return `unknown` instead. Listing them first in the intersection below makes
 * TypeScript pick them over Vitest's own overloads, while the runtime value stays Vitest's
 * `expect`. Tests that put matchers inside expected values import `expect` from here.
 */
interface UnknownAsymmetricMatchers {
  anything(): unknown;
  any(constructor: unknown): unknown;
  stringContaining(expected: string): unknown;
  stringMatching(expected: string | RegExp): unknown;
  objectContaining(expected: object): unknown;
  arrayContaining(expected: readonly unknown[]): unknown;
}

export const expect: UnknownAsymmetricMatchers & typeof vitestExpect = vitestExpect;
