import { describe, expect, it } from 'vitest';
import { bundledSystemsRoot } from './systems-root';

describe('bundledSystemsRoot', () => {
  it('is the systems folder three folders above the bundle of an app', () => {
    expect(bundledSystemsRoot('file:///opt/storywarden/apps/mcp-server/dist/main.js')).toBe(
      '/opt/storywarden/systems/'
    );
  });

  it('is the same folder for every app installed together', () => {
    expect(bundledSystemsRoot('file:///opt/storywarden/apps/tui/dist/main.js')).toBe(
      bundledSystemsRoot('file:///opt/storywarden/apps/module-check/dist/main.js')
    );
  });
});
