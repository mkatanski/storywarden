import { describe, expect, it } from 'vitest';
import { lintWithRule } from './testing/workspace';

/**
 * Pins `local/no-type-import-injection`: a constructor parameter of a decorated class whose type
 * is imported with `import type` would leave `Object` in the decorator metadata Nest injects by.
 */

const RULE = 'local/no-type-import-injection';
const FILE = 'libs/combat/src/application/probe.ts';

function messages(code: string) {
  return lintWithRule(RULE, FILE, code);
}

const typeImported = (name: string) =>
  `'${name}' is imported as a type, so Nest cannot inject it by class. Import it as a value, or inject it with @Inject(token).`;

describe('local/no-type-import-injection', () => {
  it('reports a parameter whose class is imported with import type', async () => {
    expect(
      await messages(`
        import type { Clock } from './clock';
        import { type Store } from './store';
        @Injectable()
        export class Greeter {
          constructor(private readonly clock: Clock, store: Store) {}
        }
      `)
    ).toEqual([typeImported('Clock'), typeImported('Store')]);
  });

  it('reports a type from a namespace imported with import type', async () => {
    expect(
      await messages(`
        import type * as time from './time';
        @Injectable()
        export class Greeter {
          constructor(clock: time.Clock) {}
        }
      `)
    ).toEqual([typeImported('time')]);
  });

  it('reports a type imported under another name', async () => {
    expect(
      await messages(`
        import type { Clock as Time } from './clock';
        @Injectable()
        export class Greeter {
          constructor(time: Time) {}
        }
      `)
    ).toEqual([typeImported('Time')]);
  });

  it('reports a type imported after the class', async () => {
    expect(
      await messages(`
        @Injectable()
        export class Greeter {
          constructor(clock: Clock) {}
        }
        import type { Clock } from './clock';
      `)
    ).toEqual([typeImported('Clock')]);
  });

  it('accepts a class imported as a value', async () => {
    expect(
      await messages(`
        import { Clock } from './clock';
        @Injectable()
        export class Greeter {
          constructor(private readonly clock: Clock) {}
        }
      `)
    ).toEqual([]);
  });

  it('accepts a parameter injected by a token', async () => {
    expect(
      await messages(`
        import type { Clock } from './clock';
        @Injectable()
        export class Greeter {
          constructor(@Inject(CLOCK) private readonly clock: Clock, @Inject(NOW) now: Clock) {}
        }
      `)
    ).toEqual([]);
  });

  it('ignores a class without decorators, which Nest does not construct', async () => {
    expect(
      await messages(`
        import type { Clock } from './clock';
        export class Greeter {
          constructor(private readonly clock: Clock) {}
        }
      `)
    ).toEqual([]);
  });
});
