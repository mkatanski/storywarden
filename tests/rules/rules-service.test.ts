import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { loadRulesPack } from '../../src/rules/rules-pack.js';
import { createRulesService } from '../../src/rules/rules-service.js';

describe('rules service', () => {
  it('loads a pack and finds sections with exact term search', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'codex-dm-rules-'));
    const file = path.join(dir, 'rules.json');

    writeFileSync(
      file,
      JSON.stringify({
        id: 'demo',
        system: 'demo20',
        version: '0.1.0',
        sections: [
          { id: 'skill-checks', title: 'Skill Checks', text: 'Use stealth when sneaking.' }
        ]
      })
    );

    const db = createDatabase(':memory:');
    runMigrations(db);

    const pack = loadRulesPack(file);
    const service = createRulesService(db);
    service.indexPack(pack);

    expect(service.search('stealth')).toEqual([
      expect.objectContaining({ sectionId: 'skill-checks', title: 'Skill Checks' })
    ]);
  });

  it('replaces removed sections when re-indexing a pack', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = createRulesService(db);

    service.indexPack({
      id: 'demo',
      system: 'demo20',
      version: '0.1.0',
      sections: [
        { id: 'skill-checks', title: 'Skill Checks', text: 'Use stealth when sneaking.' },
        { id: 'initiative', title: 'Initiative', text: 'Act in order.' }
      ]
    });

    service.indexPack({
      id: 'demo',
      system: 'demo20',
      version: '0.2.0',
      sections: [
        { id: 'initiative', title: 'Initiative', text: 'Act in strict order.' }
      ]
    });

    expect(
      db.prepare('SELECT COUNT(*) AS count FROM rules_sections WHERE pack_id = ?')
        .get('demo')
    ).toEqual({ count: 1 });
    expect(service.search('stealth')).toEqual([]);
    expect(service.search('strict order')).toEqual([
      expect.objectContaining({ sectionId: 'initiative', title: 'Initiative' })
    ]);
  });

  it('scopes search results to a specific indexed pack when requested', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = createRulesService(db);

    service.indexPack({
      id: 'demo@0.1.0',
      system: 'demo',
      version: '0.1.0',
      sections: [
        { id: 'combat', title: 'Combat Rules', text: 'Use focus to hold the line.' }
      ]
    });
    service.indexPack({
      id: 'other@0.1.0',
      system: 'other',
      version: '0.1.0',
      sections: [
        { id: 'magic', title: 'Magic Rules', text: 'Use focus to shape a spell.' }
      ]
    });

    expect(service.search('focus')).toEqual([
      expect.objectContaining({ packId: 'demo@0.1.0', sectionId: 'combat' }),
      expect.objectContaining({ packId: 'other@0.1.0', sectionId: 'magic' })
    ]);
    expect(service.search('focus', { packId: 'demo@0.1.0' })).toEqual([
      expect.objectContaining({ packId: 'demo@0.1.0', sectionId: 'combat' })
    ]);
    expect(service.search('focus', { packId: 'other@0.1.0' })).toEqual([
      expect.objectContaining({ packId: 'other@0.1.0', sectionId: 'magic' })
    ]);
  });

  it('rejects duplicate section ids while loading a pack', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'codex-dm-rules-'));
    const file = path.join(dir, 'rules.json');

    writeFileSync(
      file,
      JSON.stringify({
        id: 'demo',
        system: 'demo20',
        version: '0.1.0',
        sections: [
          { id: 'duplicate', title: 'First', text: 'One' },
          { id: 'duplicate', title: 'Second', text: 'Two' }
        ]
      })
    );

    expect(() => loadRulesPack(file)).toThrow(/Duplicate rules section id: duplicate/);
  });

  it('treats search terms as literal phrases', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = createRulesService(db);

    service.indexPack({
      id: 'demo',
      system: 'demo20',
      version: '0.1.0',
      sections: [
        {
          id: 'combat',
          title: 'Combat Rules',
          text: 'Use stealth when sneaking and 1 + 1 equals 2.'
        }
      ]
    });

    expect(service.search('stealth when')).toEqual([
      expect.objectContaining({ sectionId: 'combat', title: 'Combat Rules' })
    ]);
    expect(() => service.search('stealth OR sneaking')).not.toThrow();
    expect(service.search('stealth OR sneaking')).toEqual([]);
    expect(() => service.search('1 + 1')).not.toThrow();
    expect(service.search('1 + 1')).toEqual([
      expect.objectContaining({ sectionId: 'combat', title: 'Combat Rules' })
    ]);
  });

  it('does not match pack ids or section ids unless they appear in content', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = createRulesService(db);

    service.indexPack({
      id: 'pack-demo',
      system: 'demo20',
      version: '0.1.0',
      sections: [
        {
          id: 'secret-section',
          title: 'Rules Overview',
          text: 'Use stealth when sneaking.'
        }
      ]
    });

    expect(service.search('pack-demo')).toEqual([]);
    expect(service.search('secret-section')).toEqual([]);
    expect(service.search('stealth')).toEqual([
      expect.objectContaining({
        packId: 'pack-demo',
        sectionId: 'secret-section',
        title: 'Rules Overview'
      })
    ]);
  });

  it('returns no results for blank search terms', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = createRulesService(db);

    service.indexPack({
      id: 'demo',
      system: 'demo20',
      version: '0.1.0',
      sections: [
        { id: 'combat', title: 'Combat Rules', text: 'Use stealth when sneaking.' }
      ]
    });

    expect(service.search('')).toEqual([]);
    expect(service.search('   ')).toEqual([]);
  });

  it('returns no results for punctuation-only search terms', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = createRulesService(db);

    service.indexPack({
      id: 'demo',
      system: 'demo20',
      version: '0.1.0',
      sections: [
        { id: 'combat', title: 'Combat Rules', text: 'Use stealth when sneaking.' }
      ]
    });

    expect(service.search('"')).toEqual([]);
  });

  it('surfaces non-fts search errors', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const service = createRulesService({
      exec: db.exec.bind(db),
      prepare(sql: string) {
        const statement = db.prepare(sql);

        if (sql.includes('MATCH')) {
          return {
            run: statement.run.bind(statement),
            get: statement.get.bind(statement),
            all() {
              throw new Error('no such table: rules_sections_fts');
            }
          };
        }

        return statement;
      },
      transaction: db.transaction.bind(db)
    });

    expect(() => service.search('stealth')).toThrow(
      'no such table: rules_sections_fts'
    );
  });

  it('rolls back pack indexing when a section insert fails', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    db.exec(`
      CREATE TRIGGER fail_on_boom
      BEFORE INSERT ON rules_sections
      WHEN NEW.section_id = 'boom'
      BEGIN
        SELECT RAISE(FAIL, 'boom');
      END;
    `);

    const service = createRulesService(db);
    const pack = {
      id: 'demo',
      system: 'demo20',
      version: '0.1.0',
      sections: [
        { id: 'first', title: 'First', text: 'Alpha' },
        { id: 'boom', title: 'Boom', text: 'Beta' }
      ]
    };

    expect(() => service.indexPack(pack)).toThrow('boom');
    expect(db.prepare('SELECT COUNT(*) AS count FROM rules_sections').get()).toEqual({
      count: 0
    });
    expect(db.prepare('SELECT COUNT(*) AS count FROM rules_sections_fts').get()).toEqual({
      count: 0
    });
  });
});
