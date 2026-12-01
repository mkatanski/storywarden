import { describe, expect, it } from 'vitest';
import { resolvePromptBundle } from './prompt-bundle.loader';

describe('resolvePromptBundle', () => {
  it('prefers campaign overrides and otherwise uses the module locale file', () => {
    const bundle = resolvePromptBundle({
      campaignDir: new URL(
        '../../../campaigns/src/testing/fixtures/campaign-alpha/',
        import.meta.url
      ),
      locale: 'pl',
      modulePromptsRoot: new URL(
        '../../../../systems/example-fantasy/0.2.0/prompts/',
        import.meta.url
      ),
      defaultLocale: 'en',
      fragments: ['gm_contract', 'gm_narration']
    });

    expect(bundle.gm_contract).toContain('override');
    expect(bundle.gm_narration).toContain('Opisuj sceny jasno');
  });

  it('falls back to the module default locale when a locale fragment is missing', () => {
    const bundle = resolvePromptBundle({
      campaignDir: new URL(
        '../../../campaigns/src/testing/fixtures/campaign-alpha/',
        import.meta.url
      ),
      locale: 'fr',
      modulePromptsRoot: new URL(
        '../../../../systems/example-fantasy/0.2.0/prompts/',
        import.meta.url
      ),
      defaultLocale: 'en',
      fragments: ['rules_rulings']
    });

    expect(bundle.rules_rulings).toContain('Apply the written rules first.');
  });

  it('errors deterministically when a fragment is missing from every location', () => {
    expect(() =>
      resolvePromptBundle({
        campaignDir: new URL(
          '../../../campaigns/src/testing/fixtures/campaign-alpha/',
          import.meta.url
        ),
        locale: 'pl',
        modulePromptsRoot: new URL(
          '../../../../systems/example-fantasy/0.2.0/prompts/',
          import.meta.url
        ),
        defaultLocale: 'en',
        fragments: ['missing_fragment']
      })
    ).toThrow('Missing prompt fragment: missing_fragment');
  });

  it('loads optional lifecycle fragments when present and ignores them when absent', () => {
    const bundle = resolvePromptBundle({
      campaignDir: new URL(
        '../../../campaigns/src/testing/fixtures/campaign-alpha/',
        import.meta.url
      ),
      locale: 'en',
      modulePromptsRoot: new URL(
        '../../../../systems/example-fantasy/0.2.0/prompts/',
        import.meta.url
      ),
      defaultLocale: 'en',
      fragments: ['gm_contract'],
      optionalFragments: ['session_opening', 'session_wrap_up']
    });

    expect(bundle.gm_contract).toContain('You are the sole GM');
    expect(bundle.session_opening).toContain('Start the session');
    expect(bundle.session_wrap_up).toContain('Close the session');
  });

  it('rejects locales that are not a single safe path segment', () => {
    expect(() =>
      resolvePromptBundle({
        campaignDir: new URL(
          '../../../campaigns/src/testing/fixtures/campaign-alpha/',
          import.meta.url
        ),
        locale: '../outside',
        modulePromptsRoot: new URL(
          '../../../../systems/example-fantasy/0.2.0/prompts/',
          import.meta.url
        ),
        defaultLocale: 'en',
        fragments: ['gm_contract']
      })
    ).toThrow(/locale must be a single safe path segment/);
  });

  it.each(['../outside', '..', 'en/x', '/en'])(
    'rejects the default locale %j, which is no single safe path segment, before it reads a file',
    (defaultLocale) => {
      expect(() =>
        resolvePromptBundle({
          campaignDir: new URL(
            '../../../campaigns/src/testing/fixtures/campaign-alpha/',
            import.meta.url
          ),
          // A locale whose fragments the module lacks, so the default locale would be read.
          locale: 'fr',
          modulePromptsRoot: new URL(
            '../../../../systems/example-fantasy/0.2.0/prompts/',
            import.meta.url
          ),
          defaultLocale,
          fragments: ['rules_rulings']
        })
      ).toThrow('defaultLocale must be a single safe path segment');
    }
  );
});
