import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { AppConfig } from './app-config';
import { ConfigModule } from './config.module';
import { loadConfig } from './env';

describe('ConfigModule', () => {
  it('provides the configuration loadConfig reads from the environment it was given', async () => {
    const env = {
      STORYWARDEN_PROVIDER: 'openai_api',
      OPENAI_API_KEY: 'sk-test',
      OPENAI_MODEL: 'gpt-test',
      OPENAI_REASONING_EFFORT: 'high'
    };
    const app = await Test.createTestingModule({ imports: [ConfigModule.forRoot(env)] }).compile();

    try {
      expect(app.get<AppConfig>(AppConfig)).toEqual(loadConfig(env));
    } finally {
      await app.close();
    }
  });

  it("fails the bootstrap with loadConfig's error for an invalid value", async () => {
    await expect(
      Test.createTestingModule({
        imports: [ConfigModule.forRoot({ STORYWARDEN_PROVIDER: 'openai_api' })]
      }).compile()
    ).rejects.toThrow('OPENAI_API_KEY is required when STORYWARDEN_PROVIDER=openai_api');
  });
});
