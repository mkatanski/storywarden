import type { INestApplicationContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DiceSeeds } from '@storywarden/checks';
import { FixedDiceSeeds } from '@storywarden/checks/testing';
import { AgentRuntimeModule, UnconfiguredAgentRuntime } from '@storywarden/core/ai';
import { PlayModule } from '../play.module';

/**
 * Opens the application context the module example harness runs each example in (its
 * `OpenExampleContext`): a fresh in-memory database on `systemsRoot`, which reads no environment,
 * whose rolls draw `diceSeeds`, the seeds the example names, in order. The seed source is the one
 * provider it overrides, so the apps keep no way to fix the dice. The harness's type sits in its
 * spec-only folder, which `testing/` may not import, so the signature is written out.
 */
export function inMemoryPlayContexts(
  systemsRoot: string
): (diceSeeds: readonly number[]) => Promise<INestApplicationContext> {
  return async (diceSeeds) => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        PlayModule.forRoot({
          env: {},
          dataFile: ':memory:',
          systemsRoot,
          ai: AgentRuntimeModule.forRuntime(new UnconfiguredAgentRuntime())
        })
      ]
    })
      .overrideProvider(DiceSeeds)
      .useValue(new FixedDiceSeeds(diceSeeds))
      .compile();

    // CqrsModule registers the handlers when the application bootstraps.
    return moduleRef.init();
  };
}
