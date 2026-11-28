import { describe, expect, it } from 'vitest';
import { readEnvChoice } from './env-choice';

const COLOURS = ['red', 'green'] as const;

describe('readEnvChoice', () => {
  it('returns the trimmed value when it is one of the choices', () => {
    expect(readEnvChoice({ COLOUR: ' green ' }, 'COLOUR', COLOURS, 'red')).toBe('green');
  });

  it('falls back when the variable is unset or blank', () => {
    expect(readEnvChoice({}, 'COLOUR', COLOURS, 'red')).toBe('red');
    expect(readEnvChoice({ COLOUR: '  ' }, 'COLOUR', COLOURS, 'red')).toBe('red');
  });

  it('names the variable and the values it takes when the value is not one of them', () => {
    expect(() => readEnvChoice({ COLOUR: 'blue' }, 'COLOUR', COLOURS, 'red')).toThrow(
      'COLOUR must be one of red, green; got "blue"'
    );
  });
});
