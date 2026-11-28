import { describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { StaticNarrativeSystemSource } from '../testing/narrative-systems';
import { NarrativeKindCatalogs } from './narrative-kind-catalogs';

const pin = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };
const otherPin = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.1.0' };

describe('NarrativeKindCatalogs', () => {
  it("builds each pin's catalog once and keeps it", () => {
    const systems = new StaticNarrativeSystemSource();
    const read = vi.spyOn(systems, 'get');
    const catalogs = new NarrativeKindCatalogs(systems);

    const catalog = catalogs.get(pin);

    expect(catalogs.get(pin)).toBe(catalog);
    expect(catalogs.get(otherPin)).not.toBe(catalog);
    expect(read.mock.calls).toEqual([[pin], [otherPin]]);
  });

  it('keeps nothing when a build fails, so the next lookup builds again', () => {
    const systems = new StaticNarrativeSystemSource();
    const read = vi.spyOn(systems, 'get').mockImplementationOnce(() => {
      throw new Error('No system module example-fantasy@0.2.0');
    });
    const catalogs = new NarrativeKindCatalogs(systems);

    expect(() => catalogs.get(pin)).toThrow('No system module example-fantasy@0.2.0');
    expect(catalogs.get(pin)).toBe(catalogs.get(pin));
    expect(read).toHaveBeenCalledTimes(2);
  });
});
