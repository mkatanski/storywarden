import { Module } from '@nestjs/common';
import { AppConfig } from '../config/app-config';
import { AI_PROVIDER_NOT_SET } from '../ai/ai-config';
import { AgentRuntime } from '../ai/agent-runtime.port';
import { createAgentRuntime } from './create-agent-runtime';

/** The adapter of the provider the configuration names; without one, the bootstrap fails. */
function configuredRuntime({ ai }: AppConfig): AgentRuntime {
  if (ai === undefined) {
    throw new Error(AI_PROVIDER_NOT_SET);
  }

  return createAgentRuntime(ai);
}

/**
 * The `AgentRuntime` of an application context that runs a GM: the adapter of the AI provider that
 * `STORYWARDEN_PROVIDER` names, built from the `AppConfig` of the global `ConfigModule`. When the
 * environment names no provider, the bootstrap fails with `AI_PROVIDER_NOT_SET`. Only an app whose
 * sessions run the internal GM imports it (the TUI, through play's `/ai-providers`), because it
 * brings every provider SDK into the app's bundle.
 */
@Module({
  providers: [{ provide: AgentRuntime, useFactory: configuredRuntime, inject: [AppConfig] }],
  exports: [AgentRuntime]
})
export class AiModule {}
