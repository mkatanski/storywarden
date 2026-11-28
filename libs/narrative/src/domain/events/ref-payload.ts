/** A ref in an event payload: the kind and id its state stores. */
export type RefPayload = { kind: string; id: string | null };

/** The payload of an optional ref, absent when the state stores no ref in that role. */
export function optionalRefPayload(kind: string | null, id: string | null): RefPayload | undefined {
  return kind ? { kind, id } : undefined;
}
