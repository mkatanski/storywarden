// Import boundaries for src/. The rules and the allowlist are documented in
// docs/architecture/invariants.md; change them here and there together.

/** Top-level folders of src/ and the folders each one may import from. `*` means any. */
export const LAYER_RULES = {
  apps: ['use-cases', 'shared'],
  'use-cases': ['tools', 'composition', 'domains', 'infra', 'shared'],
  composition: ['tools', 'plugins', 'domains', 'infra', 'shared'],
  tools: ['domains', 'infra', 'shared'],
  plugins: ['domains', 'shared'],
  domains: ['infra', 'shared'],
  infra: ['shared'],
  shared: []
};

/** Domains under src/domains/ and the other domains each one may import, through its index.ts. */
export const DOMAIN_ALLOWLIST = {
  actors: ['audit', 'rules'],
  audit: [],
  cadence: ['actors', 'audit'],
  campaign: ['actors', 'audit'],
  'game-system': ['actors', 'cadence', 'narrative', 'resolution', 'rules'],
  narrative: ['actors', 'audit', 'campaign'],
  resolution: ['actors'],
  rules: []
};

/** Apps under src/apps/. Each may import only #use-cases/index.js and shared, never another app. */
export const APPS = ['tui', 'mcp-server', 'module-check'];

/**
 * Plugins under src/plugins/. Each may import only domain indexes and shared, never another plugin,
 * and only composition imports a plugin, through its index.ts.
 */
export const PLUGINS = ['dnd5e-srd-v1'];

const LAYERS = Object.keys(LAYER_RULES);
const DOMAINS = Object.keys(DOMAIN_ALLOWLIST);
// Folder names only contain letters and hyphens; escape the rest anyway. A hyphen needs no escape
// outside a character class, and the `u` flag ESLint uses rejects `\-`.
const any = (names) => names.map((name) => name.replace(/[/\\^$*+?.()|[\]{}]/g, '\\$&')).join('|');

function pattern(regex, message) {
  return { regex, message };
}

function forbiddenLayers(layer) {
  const allowed = LAYER_RULES[layer];
  if (allowed.includes('*')) return [];
  return LAYERS.filter((other) => other !== layer && !allowed.includes(other));
}

function layerPatterns(layer, requireDomainIndex) {
  const forbidden = forbiddenLayers(layer);
  const patterns = [
    pattern(
      `^#${any([layer])}/`,
      `Inside src/${layer}/ use relative imports, not the #${layer} alias.`
    ),
    pattern(
      `^(\\.\\./)+(${any(LAYERS)})/`,
      `Imports that leave src/${layer}/ must use a # alias, not a relative path.`
    )
  ];
  if (forbidden.length > 0) {
    patterns.push(
      pattern(
        `^#(${any(forbidden)})/`,
        `src/${layer}/ may import only from: ${LAYER_RULES[layer].join(', ') || 'nothing in src/'}.`
      )
    );
  }
  const reaches = (target) =>
    LAYER_RULES[layer].includes('*') || LAYER_RULES[layer].includes(target);
  if (requireDomainIndex && reaches('domains')) {
    patterns.push(
      pattern(
        '^#domains/[^/]+/(?!index\\.js$)',
        'Import a domain only through #domains/<domain>/index.js.'
      )
    );
  }
  // A plugin's index.ts is its public API, like a domain's.
  if (requireDomainIndex && reaches('plugins')) {
    patterns.push(
      pattern(
        '^#plugins/[^/]+/(?!index\\.js$)',
        'Import a plugin only through #plugins/<plugin>/index.js.'
      )
    );
  }
  return patterns;
}

function appPatterns(app) {
  const otherApps = APPS.filter((other) => other !== app);
  const allowed = LAYER_RULES.apps;
  return [
    pattern(
      '^#apps/',
      `Inside src/apps/${app}/ use relative imports; apps never import each other.`
    ),
    pattern(
      `^(\\.\\./)+(${any([...LAYERS, ...otherApps])})/`,
      `Imports that leave src/apps/${app}/ must use a # alias, not a relative path.`
    ),
    pattern(
      `^#(${any(LAYERS.filter((other) => other !== 'apps' && !allowed.includes(other)))})/`,
      `src/apps/${app}/ may import only from: ${allowed.join(', ')}.`
    ),
    pattern('^#use-cases/(?!index\\.js$)', 'Import use-cases only through #use-cases/index.js.')
  ];
}

function pluginPatterns(plugin, plugins, requireDomainIndex) {
  const otherPlugins = plugins.filter((other) => other !== plugin);
  const allowed = LAYER_RULES.plugins;
  const patterns = [
    pattern(
      '^#plugins/',
      `Inside src/plugins/${plugin}/ use relative imports; plugins never import each other.`
    ),
    pattern(
      `^(\\.\\./)+(${any([...LAYERS, ...otherPlugins])})/`,
      `Imports that leave src/plugins/${plugin}/ must use a # alias, and never reach another plugin.`
    ),
    pattern(
      `^#(${any(LAYERS.filter((other) => other !== 'plugins' && !allowed.includes(other)))})/`,
      `src/plugins/${plugin}/ may import only from: ${allowed.join(', ')}.`
    )
  ];
  if (requireDomainIndex) {
    patterns.push(
      pattern(
        '^#domains/[^/]+/(?!index\\.js$)',
        'Import a domain only through #domains/<domain>/index.js.'
      )
    );
  }
  return patterns;
}

function domainPatterns(domain, requireDomainIndex) {
  const allowed = DOMAIN_ALLOWLIST[domain];
  const forbiddenDomains = DOMAINS.filter((other) => other !== domain && !allowed.includes(other));
  const otherDomains = DOMAINS.filter((other) => other !== domain);
  const patterns = [
    pattern(
      `^#domains/${any([domain])}/`,
      `Inside src/domains/${domain}/ use relative imports, not the #domains/${domain} alias.`
    ),
    pattern(
      `^(\\.\\./)+(${any([...LAYERS, ...otherDomains])})/`,
      `Imports that leave src/domains/${domain}/ must use a # alias, not a relative path.`
    ),
    pattern(
      `^#(${any(forbiddenLayers('domains'))})/`,
      `src/domains/${domain}/ may import only from infra, shared and its allowed domains.`
    )
  ];
  if (forbiddenDomains.length > 0) {
    patterns.push(
      pattern(
        `^#domains/(${any(forbiddenDomains)})/`,
        `src/domains/${domain}/ may import only these domains: ${allowed.join(', ') || 'none'}. ` +
          'Add an edge to DOMAIN_ALLOWLIST in eslint/boundaries.mjs if it is intended.'
      )
    );
  }
  if (requireDomainIndex && allowed.length > 0) {
    patterns.push(
      pattern(
        `^#domains/(${any(allowed)})/(?!index\\.js$)`,
        'Import a domain only through #domains/<domain>/index.js.'
      )
    );
  }
  return patterns;
}

/**
 * One flat-config block per top-level folder of src/ (except domains, apps and plugins), one per
 * domain, one per app, one per plugin, and one for tests. The blocks match disjoint files, so each
 * file gets exactly one `no-restricted-imports` setting. `plugins` defaults to PLUGINS; the
 * boundary tests pass a second name to check the rules between plugins.
 */
export function buildBoundaryConfigs({ severity, requireDomainIndex, plugins = PLUGINS }) {
  const rule = (patterns) => ({ 'no-restricted-imports': [severity, { patterns }] });
  return [
    ...LAYERS.filter((layer) => !['domains', 'apps', 'plugins'].includes(layer)).map((layer) => ({
      name: `boundaries/${layer}`,
      files: [`src/${layer}/**/*.{ts,tsx}`],
      rules: rule(layerPatterns(layer, requireDomainIndex))
    })),
    ...DOMAINS.map((domain) => ({
      name: `boundaries/domains/${domain}`,
      files: [`src/domains/${domain}/**/*.{ts,tsx}`],
      rules: rule(domainPatterns(domain, requireDomainIndex))
    })),
    ...APPS.map((app) => ({
      name: `boundaries/apps/${app}`,
      files: [`src/apps/${app}/**/*.{ts,tsx}`],
      rules: rule(appPatterns(app))
    })),
    ...plugins.map((plugin) => ({
      name: `boundaries/plugins/${plugin}`,
      files: [`src/plugins/${plugin}/**/*.{ts,tsx}`],
      rules: rule(pluginPatterns(plugin, plugins, requireDomainIndex))
    })),
    {
      name: 'boundaries/tests',
      files: ['tests/**/*.{ts,tsx}'],
      rules: rule([
        pattern(
          '^(\\.\\./)+src/',
          'Tests import source code through # aliases, not relative paths.'
        )
      ])
    }
  ];
}
