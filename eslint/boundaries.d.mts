import type { Linter } from 'eslint';

export declare const LAYER_RULES: Readonly<Record<string, readonly string[]>>;
export declare const DOMAIN_ALLOWLIST: Readonly<Record<string, readonly string[]>>;
export declare const APPS: readonly string[];
export declare const PLUGINS: readonly string[];
export declare function buildBoundaryConfigs(options: {
  severity: 'warn' | 'error';
  requireDomainIndex: boolean;
  /** The plugin folders to build blocks for; defaults to `PLUGINS`. */
  plugins?: readonly string[];
}): Linter.Config[];
