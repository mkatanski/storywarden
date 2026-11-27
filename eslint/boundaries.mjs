// Import boundaries for src/. The rules and the allowlist are documented in
// docs/architecture/invariants.md; change them here and there together.

/** Top-level folders of src/ and the folders each one may import from. `*` means any. */
export const LAYER_RULES = {
  entrypoints: ['*'],
  tui: ['app', 'shared'],
  app: ['gm', 'tools', 'composition', 'system-modules', 'domains', 'infra', 'shared'],
  mcp: ['composition', 'tools', 'system-modules', 'infra', 'shared'],
  'module-authoring': ['composition', 'tools', 'system-modules', 'domains', 'infra', 'shared'],
  composition: ['tools', 'system-modules', 'domains', 'infra', 'shared'],
  gm: ['tools', 'domains', 'infra', 'shared'],
  tools: ['domains', 'infra', 'shared'],
  'system-modules': ['domains', 'infra', 'shared'],
  domains: ['infra', 'shared'],
  infra: ['shared'],
  shared: []
};

/** Domains under src/domains/ and the other domains each one may import, through its index.ts. */
export const DOMAIN_ALLOWLIST = {
  actors: ['rules'],
  audit: [],
  cadence: ['actors'],
  campaign: ['actors', 'audit'],
  narrative: [],
  resolution: ['actors'],
  rules: []
};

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
  const reachesDomains = LAYER_RULES[layer].includes('*') || LAYER_RULES[layer].includes('domains');
  if (requireDomainIndex && reachesDomains) {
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
 * One flat-config block per top-level folder of src/ (except domains), one per domain, and one
 * for tests. The blocks match disjoint files, so each file gets exactly one
 * `no-restricted-imports` setting.
 */
export function buildBoundaryConfigs({ severity, requireDomainIndex }) {
  const rule = (patterns) => ({ 'no-restricted-imports': [severity, { patterns }] });
  return [
    ...LAYERS.filter((layer) => layer !== 'domains').map((layer) => ({
      name: `boundaries/${layer}`,
      files: [`src/${layer}/**/*.{ts,tsx}`],
      rules: rule(layerPatterns(layer, requireDomainIndex))
    })),
    ...DOMAINS.map((domain) => ({
      name: `boundaries/domains/${domain}`,
      files: [`src/domains/${domain}/**/*.{ts,tsx}`],
      rules: rule(domainPatterns(domain, requireDomainIndex))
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
