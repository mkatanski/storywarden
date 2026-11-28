import {
  type AdvancementDerivedStateProviderRegistry,
  hasAdvancementDerivedStateProvider
} from '@storywarden/characters';
import { toErrorMessage } from '@storywarden/shared/util';
import type { ModuleDiagnosticsSink } from '../../domain/module-diagnostics';
import type { ModuleManifest } from '../../application/system-module.types';
import { loadAdvancementDerivedActorStateConfig } from './advancement-derived-state-config';
import { resolveReadableModulePath } from './module-paths';

/**
 * Resolves and loads `capabilities.advancementDerivedActorState`. Returns `undefined` when the
 * capability is not declared or its config path does not resolve, and `null` when it is invalid.
 * A provider id is known when the injected registry has it.
 */
export function loadAdvancementDerivedActorStateSection(
  manifest: ModuleManifest,
  sink: ModuleDiagnosticsSink,
  advancementProviders: AdvancementDerivedStateProviderRegistry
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
  const providerKnown = hasAdvancementDerivedStateProvider(provider, advancementProviders);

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
