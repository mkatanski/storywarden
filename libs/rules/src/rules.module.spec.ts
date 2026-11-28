import { Test } from '@nestjs/testing';
import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { DatabaseModule, DatabaseOptions } from '@storywarden/core/database';
import { RulesModule } from './rules.module';
import { RulesRepository } from './application/ports/rules.repository';
import { SqliteRulesRepository } from './infrastructure/persistence/sqlite-rules.repository';

describe('RulesModule', () => {
  it('binds the rules repository port to its SQLite adapter, which indexes and searches a pack', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        DatabaseModule.forRootAsync({ useFactory: () => new DatabaseOptions(':memory:') }),
        RulesModule
      ]
    }).compile();

    try {
      const rules = moduleRef.get<RulesRepository>(RulesRepository);

      expect(rules).toBeInstanceOf(SqliteRulesRepository);

      rules.indexPack({
        id: 'demo@0.1.0',
        system: 'demo',
        version: '0.1.0',
        sections: [{ id: 'stealth', title: 'Stealth', text: 'Roll stealth when sneaking.' }]
      });

      expect(rules.search('stealth', { packId: 'demo@0.1.0' })).toEqual([
        {
          packId: 'demo@0.1.0',
          sectionId: 'stealth',
          title: 'Stealth',
          text: 'Roll stealth when sneaking.'
        }
      ]);
      expect(rules.search('stealth', { packId: 'other@0.1.0' })).toEqual([]);
    } finally {
      await moduleRef.close();
    }
  });
});
