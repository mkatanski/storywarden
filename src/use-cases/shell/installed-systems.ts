import { listSystemSummaries } from '../storywarden/systems.js';
import type { ShellResponse } from './types.js';
import { promiseTry } from '#shared/promise-try.js';

export function listSystems(): Promise<ShellResponse> {
  return promiseTry(() => {
    const systems = listSystemSummaries();

    return {
      output:
        systems.length === 0
          ? 'No installed systems.'
          : systems
              .map(
                (system) =>
                  `${system.displayName} (${system.id}@${system.version}) | default=${system.defaultLocale} | locales=${system.supportedLocales.join(', ')}`
              )
              .join('\n')
    };
  });
}
