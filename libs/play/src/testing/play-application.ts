import type { INestApplicationContext } from '@nestjs/common';
// `@nestjs/common` marks this class as public API but exports it from its index only as a type, so
// it comes from its own module, which the package's `exports` map serves.
import { NestApplicationContextOptions } from '@nestjs/common/interfaces/nest-application-context-options.interface';
import { NestFactory } from '@nestjs/core';
import {
  AgentRuntimeModule,
  UnconfiguredAgentRuntime,
  type AgentRuntime
} from '@storywarden/core/ai';
import { PlayModule, type PlayModuleOptions } from '../play.module';

/**
 * What a spec creates the context of `PlayModule` with: its options, with the agent runtime as a
 * value. `agentRuntime` is a scripted runtime for a spec whose GM or draft agent runs; without it,
 * the context runs on `UnconfiguredAgentRuntime`, whose every run rejects. `ai` replaces the module
 * of either, for the specs of the wiring.
 */
export type PlayApplicationOptions = Omit<PlayModuleOptions, 'ai'> &
  Partial<Pick<PlayModuleOptions, 'ai'>> & {
    readonly agentRuntime?: AgentRuntime;
  };

/**
 * Nest logs nothing, as in the apps, and a failed bootstrap rejects instead of ending the process,
 * so the spec sees the error.
 */
function contextOptions(): NestApplicationContextOptions {
  const options = new NestApplicationContextOptions();
  options.logger = false;
  options.abortOnError = false;
  return options;
}

/**
 * Creates an application context of `PlayModule` for a spec, which closes it. A failed bootstrap
 * rejects with the error of the provider that failed.
 */
export function createPlayApplication({
  agentRuntime = new UnconfiguredAgentRuntime(),
  ai = AgentRuntimeModule.forRuntime(agentRuntime),
  ...options
}: PlayApplicationOptions): Promise<INestApplicationContext> {
  return NestFactory.createApplicationContext(
    PlayModule.forRoot({ ...options, ai }),
    contextOptions()
  );
}
