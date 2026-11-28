import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';
import { localPlugin } from '../../../eslint/no-type-import-injection.mjs';

/**
 * Pins `local/no-type-import-injection`: a constructor parameter of a decorated class whose type
 * is imported with `import type` would leave `Object` in the decorator metadata Nest injects by.
 */

const linter = new Linter();
const configs: Linter.Config[] = [
  {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { local: localPlugin },
    rules: { 'local/no-type-import-injection': 'error' }
  }
];

function messages(code: string) {
  return linter.verify(code, configs, { filename: 'probe.ts' }).map((message) => message.message);
}

/** The rule's message ids, or the text of a parse error. */
function messageIds(code: string) {
  return linter
    .verify(code, configs, { filename: 'probe.ts' })
    .map((message) => message.messageId ?? message.message);
}

describe('local/no-type-import-injection', () => {
  it('reports a parameter whose class is imported with import type', () => {
    expect(
      messages(`
        import type { Clock } from './clock';
        import { type Store } from './store';
        @Injectable()
        export class Greeter {
          constructor(private readonly clock: Clock, store: Store) {}
        }
      `)
    ).toEqual([
      "'Clock' is imported as a type, so Nest cannot inject it by class. Import it as a value, or inject it with @Inject(token).",
      "'Store' is imported as a type, so Nest cannot inject it by class. Import it as a value, or inject it with @Inject(token)."
    ]);
  });

  it('reports a type from a namespace imported with import type', () => {
    expect(
      messageIds(`
        import type * as time from './time';
        @Injectable()
        export class Greeter {
          constructor(clock: time.Clock) {}
        }
      `)
    ).toEqual(['typeImport']);
  });

  it('reports a type imported under another name', () => {
    expect(
      messages(`
        import type { Clock as Time } from './clock';
        @Injectable()
        export class Greeter {
          constructor(time: Time) {}
        }
      `)
    ).toEqual([
      "'Time' is imported as a type, so Nest cannot inject it by class. Import it as a value, or inject it with @Inject(token)."
    ]);
  });

  it('reports a type imported after the class', () => {
    expect(
      messageIds(`
        @Injectable()
        export class Greeter {
          constructor(clock: Clock) {}
        }
        import type { Clock } from './clock';
      `)
    ).toEqual(['typeImport']);
  });

  it('accepts a class imported as a value', () => {
    expect(
      messageIds(`
        import { Clock } from './clock';
        @Injectable()
        export class Greeter {
          constructor(private readonly clock: Clock) {}
        }
      `)
    ).toEqual([]);
  });

  it('accepts a parameter injected by a token', () => {
    expect(
      messageIds(`
        import type { Clock } from './clock';
        @Injectable()
        export class Greeter {
          constructor(@Inject(CLOCK) private readonly clock: Clock, @Inject(NOW) now: Clock) {}
        }
      `)
    ).toEqual([]);
  });

  it('ignores a class without decorators, which Nest does not construct', () => {
    expect(
      messageIds(`
        import type { Clock } from './clock';
        export class Greeter {
          constructor(private readonly clock: Clock) {}
        }
      `)
    ).toEqual([]);
  });
});
