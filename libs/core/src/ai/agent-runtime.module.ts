import { Module, type DynamicModule } from '@nestjs/common';
import { AgentRuntime } from './agent-runtime.port';

/**
 * Provides a runtime the app already holds as the application context's `AgentRuntime`: the MCP
 * server's `UnconfiguredAgentRuntime`, since the client's model is its GM, or a spec's scripted
 * runtime. It imports no provider SDK; the configured provider's adapter comes from `AiModule` in
 * `@storywarden/core/ai-providers`.
 */
@Module({})
export class AgentRuntimeModule {
  static forRuntime(runtime: AgentRuntime): DynamicModule {
    return {
      module: AgentRuntimeModule,
      providers: [{ provide: AgentRuntime, useValue: runtime }],
      exports: [AgentRuntime]
    };
  }
}
