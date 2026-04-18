import { describe, expect, it } from 'vitest';
import { resolvePromptBundle } from '../../src/prompts/prompt-resolver.js';

describe('resolvePromptBundle', () => {
  it('prefers campaign overrides and otherwise uses the module locale file', () => {
    const bundle = resolvePromptBundle({
      campaignDir: new URL('../fixtures/campaign-alpha/', import.meta.url),
      locale: 'pl',
      modulePromptsRoot: new URL(
        '../../systems/example-fantasy/0.2.0/prompts/',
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
      campaignDir: new URL('../fixtures/campaign-alpha/', import.meta.url),
      locale: 'fr',
      modulePromptsRoot: new URL(
        '../../systems/example-fantasy/0.2.0/prompts/',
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
        campaignDir: new URL('../fixtures/campaign-alpha/', import.meta.url),
        locale: 'pl',
        modulePromptsRoot: new URL(
          '../../systems/example-fantasy/0.2.0/prompts/',
          import.meta.url
        ),
        defaultLocale: 'en',
        fragments: ['missing_fragment']
      })
    ).toThrowError('Missing prompt fragment: missing_fragment');
  });

  it('rejects locales that are not a single safe path segment', () => {
    expect(() =>
      resolvePromptBundle({
        campaignDir: new URL('../fixtures/campaign-alpha/', import.meta.url),
        locale: '../outside',
        modulePromptsRoot: new URL(
          '../../systems/example-fantasy/0.2.0/prompts/',
          import.meta.url
        ),
        defaultLocale: 'en',
        fragments: ['gm_contract']
      })
    ).toThrowError(/locale must be a single safe path segment/);
  });
});
