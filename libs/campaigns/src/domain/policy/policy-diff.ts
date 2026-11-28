import type { CampaignPolicy } from './policy.types';

export type PolicyDiffEntry = {
  path: string;
  from: unknown;
  to: unknown;
};

function flattenPolicy(value: unknown, prefix = ''): Map<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return new Map([[prefix, value]]);
  }

  const entries = new Map<string, unknown>();

  for (const [key, child] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;

    for (const [childPath, childValue] of flattenPolicy(child, path)) {
      entries.set(childPath, childValue);
    }
  }

  return entries;
}

export function diffPolicies(from: CampaignPolicy, to: CampaignPolicy): PolicyDiffEntry[] {
  const left = flattenPolicy(from);
  const right = flattenPolicy(to);
  const paths = new Set([...left.keys(), ...right.keys()]);

  return Array.from(paths)
    .sort()
    .filter((path) => path !== 'schemaVersion' && path !== 'version')
    .flatMap((path) => {
      const before = left.get(path);
      const after = right.get(path);

      return Object.is(before, after) ? [] : [{ path, from: before, to: after }];
    });
}
