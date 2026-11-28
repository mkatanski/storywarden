/**
 * An object inside an aggregate with an identity of its own: two entities are the same when they
 * are instances of the same class with the same id, whatever state each holds. Only its aggregate
 * root changes it, so the root guards the invariants that span its entities. The aggregate root
 * itself extends `AggregateRoot`, which carries an id the same way.
 */
export abstract class Entity {
  constructor(readonly id: string) {}

  equals(other: Entity): boolean {
    return other.constructor === this.constructor && other.id === this.id;
  }
}
