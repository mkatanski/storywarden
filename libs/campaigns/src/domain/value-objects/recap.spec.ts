import { describe, expect, it } from 'vitest';
import { Recap } from './recap';

describe('Recap', () => {
  it('adds an exchange as a player line and a GM line', () => {
    expect(Recap.of('').withExchange('I open the door.', 'It creaks.').text).toBe(
      'Player: I open the door.\nGM: It creaks.'
    );
  });

  it('drops blank lines and trims each line before it adds an exchange', () => {
    const recap = Recap.of('  Player: Hello.  \n\n GM: Welcome. \n');

    expect(recap.withExchange('Bye.', 'Farewell.').text).toBe(
      'Player: Hello.\nGM: Welcome.\nPlayer: Bye.\nGM: Farewell.'
    );
  });

  it('keeps the twelve most recent lines', () => {
    const exchanges = Array.from({ length: 7 }, (_, index) => String(index + 1));
    const recap = exchanges.reduce(
      (current, turn) => current.withExchange(`input ${turn}`, `response ${turn}`),
      Recap.of('')
    );
    const lines = recap.text.split('\n');

    expect(lines).toHaveLength(12);
    expect(lines.at(0)).toBe('Player: input 2');
    expect(lines.at(-1)).toBe('GM: response 7');
  });

  it('leaves the recap it extends as it was', () => {
    const recap = Recap.of('GM: Welcome.');

    recap.withExchange('Hello.', 'Hi.');

    expect(recap.text).toBe('GM: Welcome.');
    expect(Recap.of('GM: Welcome.').equals(recap)).toBe(true);
  });
});
