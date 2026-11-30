import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { ModuleRef } from './module-ref';

describe('ModuleRef', () => {
  it('names a module as <id>@<version>, from its parts or from a pin', () => {
    const ref = ModuleRef.ofPin({ systemModuleId: 'srd5e-basic', systemModuleVersion: '1.0.0' });

    expect(ref.toString()).toBe('srd5e-basic@1.0.0');
    expect([ref.id, ref.version]).toEqual(['srd5e-basic', '1.0.0']);
    expect(ModuleRef.of('srd5e-basic', '1.0.0').toString()).toBe('srd5e-basic@1.0.0');
  });

  it('equals a ref with the same id and version only', () => {
    const ref = ModuleRef.of('example-fantasy', '0.2.0');

    expect(ref.equals(ModuleRef.of('example-fantasy', '0.2.0'))).toBe(true);
    expect(ref.equals(ModuleRef.of('example-fantasy', '0.3.0'))).toBe(false);
    expect(ref.equals(ModuleRef.of('example-scifi', '0.2.0'))).toBe(false);
  });
});
