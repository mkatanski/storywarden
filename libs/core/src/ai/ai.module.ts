import { Module, type DynamicModule } from '@nestjs/common';
import { AppConfig } from '../config/app-config';
import { AgentRuntime } from './agent-runtime.port';
import { createAgentRuntime } from './create-agent-runtime';

export type AiModuleOptions = {
  /** Replaces the configured provider's runtime; specs pass a scripted one. */
  readonly agentRuntime?: AgentRuntime;
};

/** The `AgentRuntime` of the application context: the configured provider's adapter. */
@Module({})
export class AiModule {
  static forRoot({ agentRuntime }: AiModuleOptions = {}): DynamicModule {
    return {
      module: AiModule,
      providers: [
        agentRuntime === undefined
          ? {
              provide: AgentRuntime,
              useFactory: (config: AppConfig) => createAgentRuntime(config.ai),
              inject: [AppConfig]
            }
          : { provide: AgentRuntime, useValue: agentRuntime }
      ],
      exports: [AgentRuntime]
    };
  }
}
