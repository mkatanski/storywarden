import { z } from 'zod';
import { toErrorMessage } from '../core/error-message.js';

function decodeSegment(segment: string) {
  return segment.replace(/~1/g, '/').replace(/~0/g, '~');
}

function isDangerousSegment(segment: string) {
  return segment === '__proto__' || segment === 'constructor' || segment === 'prototype';
}

function pointerSegments(pointer: string) {
  if (pointer === '') {
    return [];
  }

  if (!pointer.startsWith('/')) {
    throw new Error(`Invalid JSON Pointer: ${pointer}`);
  }

  return pointer
    .split('/')
    .slice(1)
    .map(decodeSegment)
    .map((segment) => {
      if (isDangerousSegment(segment)) {
        throw new Error(`Dangerous JSON Pointer segment: ${segment}`);
      }

      return segment;
    });
}

function isIndex(segment: string) {
  return /^[0-9]+$/.test(segment);
}

export const safeJsonPointerPathSchema = z
  .string()
  .min(1)
  .superRefine((pointer, ctx) => {
    try {
      pointerSegments(pointer);
    } catch (error) {
      ctx.addIssue({
        code: 'custom',
        message: toErrorMessage(error)
      });
    }
  });

export function getPointer(value: unknown, pointer: string): unknown {
  const segments = pointerSegments(pointer);

  return segments.reduce<unknown>((current, segment) => {
    if (current === null || typeof current !== 'object') {
      return undefined;
    }

    if (!Object.hasOwn(current, segment)) {
      return undefined;
    }

    return (current as Record<string, unknown>)[segment];
  }, value);
}

export function setPointer<T>(value: T, pointer: string, nextValue: unknown): T {
  const segments = pointerSegments(pointer);
  const lastSegment = segments.at(-1);

  if (lastSegment === undefined) {
    return nextValue as T;
  }

  if (value === null || typeof value !== 'object') {
    throw new Error('Cannot set a JSON Pointer on a non-object value');
  }

  const root = structuredClone(value) as Record<string, unknown>;
  let current: Record<string, unknown> = root;

  for (let index = 0; index < segments.length - 1; index += 1) {
    const segment = segments[index];
    if (!Object.hasOwn(current, segment)) {
      const nextSegment = segments[index + 1];
      const nextContainer: Record<string, unknown> | unknown[] = isIndex(nextSegment) ? [] : {};
      current[segment] = nextContainer;
      current = nextContainer as Record<string, unknown>;
      continue;
    }

    const existing = current[segment];

    if (existing !== null && typeof existing === 'object') {
      current = existing as Record<string, unknown>;
      continue;
    }

    const nextSegment = segments[index + 1];
    const nextContainer: Record<string, unknown> | unknown[] = isIndex(nextSegment) ? [] : {};
    current[segment] = nextContainer;
    current = nextContainer as Record<string, unknown>;
  }

  current[lastSegment] = nextValue;
  return root as T;
}
