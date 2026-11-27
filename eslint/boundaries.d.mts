import type { Linter } from 'eslint';

export declare const LAYER_RULES: Readonly<Record<string, readonly string[]>>;
export declare const DOMAIN_ALLOWLIST: Readonly<Record<string, readonly string[]>>;
export declare const APPS: readonly string[];
export declare function buildBoundaryConfigs(options: {
  severity: 'warn' | 'error';
  requireDomainIndex: boolean;
}): Linter.Config[];
