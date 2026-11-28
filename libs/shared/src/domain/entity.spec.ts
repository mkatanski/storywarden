import { describe, expect, it } from 'vitest';
import { Entity } from './entity';

class Combatant extends Entity {
  hitPoints = 10;

  takeDamage(amount: number): void {
    this.hitPoints -= amount;
  }
}

class Summon extends Entity {}

describe('Entity', () => {
  it('keeps its id', () => {
    expect(new Combatant('pc-1').id).toBe('pc-1');
  });

  it('is the same entity as an instance of its class with the same id, whatever its state', () => {
    const wounded = new Combatant('pc-1');

    wounded.takeDamage(4);

    expect(wounded.equals(new Combatant('pc-1'))).toBe(true);
  });

  it('differs from an entity with another id', () => {
    expect(new Combatant('pc-1').equals(new Combatant('pc-2'))).toBe(false);
  });

  it('differs from an entity of another class with the same id', () => {
    expect(new Combatant('wolf-1').equals(new Summon('wolf-1'))).toBe(false);
  });
});
