import type { SystemModulePin } from '@storywarden/shared/domain';

/**
 * What the characters context reads from a pinned module's files, kept once per pin, as
 * game-systems keeps the module itself. A read that throws keeps nothing, so the next lookup
 * reads the file again.
 */
export class PinnedModuleCache<T> {
  private readonly values = new Map<string, T>();

  get(pin: SystemModulePin, read: () => T): T {
    const key = `${pin.systemModuleId}@${pin.systemModuleVersion}`;
    const cached = this.values.get(key);

    if (cached !== undefined) {
      return cached;
    }

    const value = read();

    this.values.set(key, value);
    return value;
  }
}
