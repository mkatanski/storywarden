import { Module, type DynamicModule } from '@nestjs/common';
import { AppConfig } from '../config/app-config';
import { AI_PROVIDER_NOT_SET } from './ai-config';
import { AgentRuntime } from './agent-runtime.port';
import { createAgentRuntime } from './create-agent-runtime';
import { UnconfiguredAgentRuntime } from './unconfigured-agent-runtime';

export type AiModuleOptions = {
  /** Replaces the configured provider's runtime; specs pass a scripted one. */
  readonly agentRuntime?: AgentRuntime;
  /**
   * Fails the bootstrap when the environment names no provider. Without it, such a context gets a
   * runtime that rejects every run and generation (`UnconfiguredAgentRuntime`).
   */
  readonly requireProvider?: boolean;
};

/** The configured provider's adapter, or what a context gets when the environment names none. */
function configuredRuntime({ ai }: AppConfig, requireProvider: boolean): AgentRuntime {
  if (ai !== undefined) {
    return createAgentRuntime(ai);
  }

  if (requireProvider) {
    throw new Error(AI_PROVIDER_NOT_SET);
  }

  return new UnconfiguredAgentRuntime();
}

/**
 * The `AgentRuntime` of the application context: the configured provider's adapter, or, when the
 * environment names none and none is required, `UnconfiguredAgentRuntime`.
 */
@Module({})
export class AiModule {
  static forRoot({ agentRuntime, requireProvider = false }: AiModuleOptions = {}): DynamicModule {
    return {
      module: AiModule,
      providers: [
        agentRuntime === undefined
          ? {
              provide: AgentRuntime,
              useFactory: (config: AppConfig) => configuredRuntime(config, requireProvider),
              inject: [AppConfig]
            }
          : { provide: AgentRuntime, useValue: agentRuntime }
      ],
      exports: [AgentRuntime]
    };
  }
}
