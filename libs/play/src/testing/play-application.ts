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
 * What a spec's context runs its GM and draft agent on, one or the other, so that a spec cannot pass
 * a runtime that a module then silently replaces: `agentRuntime`, a scripted runtime, or by default
 * `UnconfiguredAgentRuntime`, whose every run rejects; or `ai`, the module that provides the
 * runtime, for the specs of the wiring (`AiModule`, or one whose factory fails).
 */
export type PlayApplicationRuntime =
  | { readonly agentRuntime?: AgentRuntime; readonly ai?: never }
  | { readonly ai: PlayModuleOptions['ai']; readonly agentRuntime?: never };

/** What a spec creates the context of `PlayModule` with: its options, with the runtime as above. */
export type PlayApplicationOptions = Omit<PlayModuleOptions, 'ai'> & PlayApplicationRuntime;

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
