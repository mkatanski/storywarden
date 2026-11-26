import { loadAdvancementDerivedActorStateConfig } from '../../advancement-derived-state/config-loader.js';
import { hasAdvancementDerivedStateProvider } from '../../advancement-derived-state/provider-registry.js';
import { toErrorMessage } from '../../core/error-message.js';
import type { ModuleDiagnosticsSink } from '../diagnostics.js';
import type { RawModuleManifest } from './manifest.js';
import { resolveReadableModulePath } from './module-paths.js';

/**
 * Resolves and loads `capabilities.advancementDerivedActorState`. Returns `undefined` when the
 * capability is not declared or its config path does not resolve, and `null` when it is invalid.
 */
export function loadAdvancementDerivedActorStateSection(
  manifest: RawModuleManifest,
  sink: ModuleDiagnosticsSink
) {
  const capability = manifest.capabilities?.advancementDerivedActorState;
  const configPath = capability
    ? resolveReadableModulePath(
        sink,
        capability.config,
        'file',
        'capabilities.advancementDerivedActorState.config'
      )
    : null;

  if (!configPath || !capability) {
    return undefined;
  }

  const provider = capability.provider;
  const providerKnown = hasAdvancementDerivedStateProvider(provider);

  if (!providerKnown) {
    sink.error({
      code: 'module_advancement_derived_actor_state_provider_invalid',
      message: `Unknown advancement-derived-state provider: ${provider}`,
      file: 'module.yaml',
      path: 'capabilities.advancementDerivedActorState.provider'
    });
  }

  try {
    const config = loadAdvancementDerivedActorStateConfig(configPath);

    if (!providerKnown) {
      return null;
    }

    return {
      provider,
      configPath,
      config
    };
  } catch (error) {
    sink.fileError(
      'module_advancement_derived_actor_state_invalid',
      `Invalid advancement-derived-state config at ${configPath}: ${toErrorMessage(error)}`,
      capability.config
    );
    return null;
  }
}
