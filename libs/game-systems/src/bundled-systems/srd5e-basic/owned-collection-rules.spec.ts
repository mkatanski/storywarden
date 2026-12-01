import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { afterEach, describe, it } from 'vitest';
import { defined, expect } from '@storywarden/shared/testing';
import type { CampaignContext, PackScopedRef } from '@storywarden/shared/domain';
import {
  CharacterRepository,
  ExportCharacterCommand,
  GetPowerStateQuery,
  GrantOwnedItemCommand,
  ImportCharacterCommand,
  ListOwnedItemsQuery,
  PreparePowerCommand,
  ReloadCharacterCommand,
  SetOwnedItemLocationCommand,
  UnpreparePowerCommand,
  type OwnedItemInstance
} from '@storywarden/characters';
import { charactersCampaign, charactersSession } from '@storywarden/characters/testing';
import { seedCampaign, seedSession } from '@storywarden/core/testing';
import { loadSystemModule } from '../../infrastructure/system-module.loader';
import { closeCharactersModules, openCharactersModule } from '../../testing/characters-module';
import { builtInAdvancementProviders } from '../../testing/providers';
import { moduleUrl, srd5eBasicLookup } from '../../testing/srd5e-basic';

const tempDirs: string[] = [];

afterEach(async () => {
  await closeCharactersModules();

  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const srd5eBasicPin: CampaignContext['system'] = {
  systemModuleId: 'srd5e-basic',
  systemModuleVersion: '1.0.0'
};

/**
 * The character commands on `srd5e-basic@1.0.0` with the `srd5e_v1` provider and its lookup over
 * the module's compendium, a campaign pinned to it, and a session of the campaign in turn
 * `turn_1`. `importTemplate` imports a starter character; `events()` reads the event log.
 */
async function openSrd5eCharacters() {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'storywarden-srd5e-collections-'));
  tempDirs.push(dataDir);
  const fixture = await openCharactersModule({
    dataDir,
    system: loadSystemModule(moduleUrl, builtInAdvancementProviders),
    rules: { advancementDerivedStateLookup: srd5eBasicLookup() }
  });
  const { commandBus, queryBus, db } = fixture;
  const campaignId = seedCampaign(db, { name: 'Briarbridge', playMode: 'solo', ...srd5eBasicPin });
  const campaign = charactersCampaign(campaignId, { system: srd5eBasicPin });
  const sessionId = seedSession(db, { id: 'session_1', campaignId, title: 'Session' });
  db.prepare(
    `INSERT INTO turns (id, session_id, sequence, policy_version_id, status)
     VALUES ('turn_1', ?, 1, 1, 'in_progress')`
  ).run(sessionId);
  const session = charactersSession(campaign, sessionId, {
    turnId: 'turn_1',
    policyVersionId: 1
  });

  const importTemplate = async (templateId: string) => {
    const { characterId } = await commandBus.execute(
      new ImportCharacterCommand(campaign, null, templateId)
    );

    return { kind: 'character' as const, id: characterId };
  };
  const items = (owner: { kind: 'character'; id: string }) =>
    queryBus.execute(new ListOwnedItemsQuery(session, owner));
  const itemOf = async (owner: { kind: 'character'; id: string }, itemId: string) =>
    defined(
      (await items(owner)).find((item) => item.itemRef.id === itemId),
      `owned ${itemId}`
    );
  const grant = (owner: { kind: 'character'; id: string }, itemId: string) =>
    commandBus.execute(
      new GrantOwnedItemCommand(session, {
        owner,
        itemRef: { kind: 'item', id: itemId },
        quantity: 1
      })
    );
  const move = (
    item: OwnedItemInstance,
    location: 'carried' | 'equipped',
    assignmentKey?: string
  ) =>
    commandBus.execute(
      new SetOwnedItemLocationCommand(session, {
        itemInstanceId: item.id,
        location,
        ...(assignmentKey ? { assignmentKey } : {})
      })
    );
  const prepare = (owner: { kind: 'character'; id: string }, powerRef: PackScopedRef) =>
    commandBus.execute(new PreparePowerCommand(session, { owner, powerRef }));
  const powerState = (owner: { kind: 'character'; id: string }) =>
    queryBus.execute(new GetPowerStateQuery(session, owner));
  const preparedIds = async (owner: { kind: 'character'; id: string }) =>
    (await powerState(owner)).prepared.map((prepared) => prepared.powerRef.id);
  const events = () =>
    (
      db.prepare('SELECT kind, payload_json, turn_id FROM event_log ORDER BY id').all() as Array<{
        kind: string;
        payload_json: string;
        turn_id: string | null;
      }>
    ).map((row) => ({
      kind: row.kind,
      payload: JSON.parse(row.payload_json) as unknown,
      turnId: row.turn_id
    }));

  return {
    ...fixture,
    campaign,
    session,
    importTemplate,
    items,
    itemOf,
    grant,
    move,
    prepare,
    powerState,
    preparedIds,
    events
  };
}

const spell = (id: string): PackScopedRef => ({ kind: 'spell', id });

type ExportedSheet = {
  identity: Record<string, unknown>;
  mechanics: Record<string, unknown> & { equipped: Record<string, unknown> };
};

/** Exports the character's sheet and applies `edit` to it, as a player edits the YAML before a reload. */
async function editSheet(
  fixture: Awaited<ReturnType<typeof openSrd5eCharacters>>,
  characterId: string,
  edit: (sheet: ExportedSheet) => void
) {
  const { filePath } = await fixture.commandBus.execute(
    new ExportCharacterCommand(fixture.campaign, null, characterId, 'gm')
  );
  const sheet = YAML.parse(readFileSync(filePath, 'utf8')) as ExportedSheet;
  edit(sheet);
  writeFileSync(filePath, YAML.stringify(sheet), 'utf8');
}

/**
 * Edits the starter Cleric's sheet to level 1, without a subclass, with Bless prepared and `armor`
 * equipped on the sheet.
 */
function editToLevelOne(
  fixture: Awaited<ReturnType<typeof openSrd5eCharacters>>,
  characterId: string,
  armor = 'chain_shirt'
) {
  return editSheet(fixture, characterId, (sheet) => {
    delete sheet.identity.subclassName;
    sheet.mechanics.level = 1;
    sheet.mechanics.advancement = {
      tracks: [{ trackId: 'class_progression', rank: 1, selections: [], breakpointIds: [] }]
    };
    sheet.mechanics.preparedSpells = ['bless'];
    sheet.mechanics.equipped.armor = armor;
  });
}

/** Edits a Cleric's sheet to level 3, with the Life Domain, as a player advances the Cleric. */
function editToLevelThree(
  fixture: Awaited<ReturnType<typeof openSrd5eCharacters>>,
  characterId: string
) {
  return editSheet(fixture, characterId, (sheet) => {
    sheet.identity.subclassName = 'Life Domain';
    sheet.mechanics.level = 3;
    sheet.mechanics.advancement = {
      tracks: [
        {
          trackId: 'class_progression',
          rank: 3,
          selections: [{ kind: 'subclass', id: 'life_domain' }],
          breakpointIds: []
        }
      ]
    };
  });
}

describe('srd5e-basic owned items and prepared powers', () => {
  it('lets a Fighter wear one suit of armor and wield one shield at a time', async () => {
    const { importTemplate, itemOf, grant, move, items, events } = await openSrd5eCharacters();
    const fighter = await importTemplate('ironvale-fighter');
    const chainMail = await itemOf(fighter, 'chain_mail');
    const leather = await grant(fighter, 'leather_armor');
    const firstShield = await grant(fighter, 'shield');
    const secondShield = await grant(fighter, 'shield');
    const before = events().length;

    await expect(move(leather, 'equipped', 'armor')).rejects.toThrow(
      'Cannot move item:leather_armor to equipped (armor): a character wears one suit of armor at a time, and chain_mail is equipped; move it to carried first'
    );
    // The rule counts a suit of armor under any key.
    await expect(move(leather, 'equipped', 'weapon')).rejects.toThrow(
      /a character wears one suit of armor at a time/
    );
    await move(firstShield, 'equipped', 'shield');
    await expect(move(secondShield, 'equipped', 'shield')).rejects.toThrow(
      'Cannot move item:shield to equipped (shield): a character wields one shield at a time, and shield is equipped; move it to carried first'
    );
    // A refused move writes and logs nothing.
    expect(
      events()
        .slice(before)
        .map((event) => event.kind)
    ).toEqual(['owned_item_location_changed', 'character_state_reconciled']);

    await move(chainMail, 'carried');
    await move(leather, 'equipped', 'armor');

    expect(
      (await items(fighter))
        .filter((item) => item.location === 'equipped')
        .map((item) => `${item.itemRef.id}:${String(item.assignmentKey)}`)
        .sort()
    ).toEqual(['greatsword:weapon', 'leather_armor:armor', 'shield:shield']);
  });

  it("lets a Cleric prepare only its class's spells of a level it has slots for, up to its limit", async () => {
    const { importTemplate, prepare, powerState, preparedIds } = await openSrd5eCharacters();
    // Level 3, Life Domain: Aid, Bless, Cure Wounds and Lesser Restoration are always prepared,
    // so Guiding Bolt and Shield of Faith are the two of its six prepared spells that count.
    const cleric = await importTemplate('briarbridge-cleric');

    expect((await powerState(cleric)).preparationRules).toEqual([
      'A level 3 Cleric prepares spells of the Cleric spell list: cantrips, and spells of a level it has spell slots for (it has spell slots up to level 2).',
      'It prepares 6 spells of level 1 or higher, and 2 are prepared (guiding_bolt, shield_of_faith). Cantrips, and the spells it always has prepared, do not count.',
      'The spells it always has prepared (aid, bless, cure_wounds, lesser_restoration) stay prepared whether or not they are listed as prepared: they need no preparing, and unpreparing one leaves it prepared.'
    ]);

    for (const id of ['bane', 'command', 'healing_word', 'hold_person']) {
      await prepare(cleric, spell(id));
    }

    await expect(prepare(cleric, spell('spiritual_weapon'))).rejects.toThrow(
      'Cannot prepare spell:spiritual_weapon: a level 3 Cleric prepares 6 spells of level 1 or higher, and 6 are prepared (bane, command, guiding_bolt, healing_word, hold_person, shield_of_faith); unprepare one first'
    );
    // Cantrips do not count; a feature the Dwarf's species grants is not a spell to prepare.
    await prepare(cleric, spell('guidance'));
    await expect(prepare(cleric, { kind: 'feature', id: 'dwarven_resilience' })).rejects.toThrow(
      'Cannot prepare feature:dwarven_resilience: a level 3 Cleric prepares only spells of the Cleric spell list, and feature:dwarven_resilience is not one'
    );

    expect(await preparedIds(cleric)).toEqual([
      'aid',
      'bane',
      'bless',
      'command',
      'cure_wounds',
      'guidance',
      'guiding_bolt',
      'healing_word',
      'hold_person',
      'lesser_restoration',
      'shield_of_faith'
    ]);
  });

  it('refuses every spell to a Fighter', async () => {
    const { importTemplate, prepare, powerState } = await openSrd5eCharacters();
    const fighter = await importTemplate('ironvale-fighter');

    // The Soldier's feat is granted, but a Fighter prepares nothing.
    await expect(prepare(fighter, { kind: 'feat', id: 'savage_attacker' })).rejects.toThrow(
      'Cannot prepare feat:savage_attacker: a Fighter prepares no spells'
    );
    expect((await powerState(fighter)).preparationRules).toEqual(['A Fighter prepares no spells.']);
  });

  it('compiles a starter Fighter who carries its armor and weapon with no armor and no weapon attack', async () => {
    const fixture = await openSrd5eCharacters();
    const { importTemplate, itemOf, move } = fixture;
    const characters = fixture.moduleRef.get(CharacterRepository);
    const fighter = await importTemplate('ironvale-fighter');

    // Chain Mail is a flat 16; the Greatsword adds Strength 17 (+3) and the proficiency bonus.
    expect(characters.get(fighter.id)?.derivedCache).toMatchObject({
      defense: { armorClass: 16 },
      attacks: { greatsword: { hitBonus: 5 } }
    });

    await move(await itemOf(fighter, 'chain_mail'), 'carried');
    await move(await itemOf(fighter, 'greatsword'), 'carried');

    // 10 and Dexterity 13 (+1). The sheet still names the Chain Mail and the Greatsword, which
    // only seeded the Fighter's items.
    const derivedCache = characters.get(fighter.id)?.derivedCache;
    expect(derivedCache).toMatchObject({ defense: { armorClass: 11 } });
    expect(derivedCache?.attacks).toEqual({});
  });

  it('compiles a starter Cleric who unprepares every spell with only the Life Domain spells prepared', async () => {
    const fixture = await openSrd5eCharacters();
    const { commandBus, session, importTemplate, preparedIds } = fixture;
    const characters = fixture.moduleRef.get(CharacterRepository);
    const cleric = await importTemplate('briarbridge-cleric');
    const seeded = await preparedIds(cleric);

    expect(seeded).toHaveLength(6);

    for (const id of seeded) {
      await commandBus.execute(
        new UnpreparePowerCommand(session, { owner: cleric, powerRef: spell(id) })
      );
    }

    // The sheet still names the six spells, which only seeded the Cleric's prepared spells. A
    // level 3 Life Domain Cleric always has the four domain spells prepared, so they stay.
    expect(await preparedIds(cleric)).toEqual([]);
    expect(characters.get(cleric.id)?.derivedCache).toMatchObject({
      spellcasting: { preparedSpells: ['aid', 'bless', 'cure_wounds', 'lesser_restoration'] }
    });
  });

  it('gives a Cleric who reaches level 3 with the Life Domain its domain spells, though none is prepared', async () => {
    const fixture = await openSrd5eCharacters();
    const { commandBus, campaign, session, importTemplate, preparedIds } = fixture;
    const characters = fixture.moduleRef.get(CharacterRepository);
    const cleric = await importTemplate('briarbridge-cleric');
    const derivedCache = () => characters.get(cleric.id)?.derivedCache;

    // At level 1 the reload unprepares Aid and Lesser Restoration, and the player unprepares Bless
    // and Cure Wounds: a level 1 Cleric has no spell always prepared.
    await editToLevelOne(fixture, cleric.id);
    await commandBus.execute(new ReloadCharacterCommand(campaign, session, cleric.id, 'player'));
    for (const id of ['bless', 'cure_wounds']) {
      await commandBus.execute(
        new UnpreparePowerCommand(session, { owner: cleric, powerRef: spell(id) })
      );
    }
    expect(await preparedIds(cleric)).toEqual(['guiding_bolt', 'shield_of_faith']);
    expect(derivedCache()).toMatchObject({
      spellcasting: { preparedSpells: ['guiding_bolt', 'shield_of_faith'] }
    });

    // The player advances the Cleric to level 3 and takes the Life Domain.
    await editToLevelThree(fixture, cleric.id);
    await commandBus.execute(new ReloadCharacterCommand(campaign, session, cleric.id, 'player'));

    expect(await preparedIds(cleric)).toEqual(['guiding_bolt', 'shield_of_faith']);
    expect(derivedCache()).toMatchObject({
      spellcasting: {
        preparedSpells: [
          'guiding_bolt',
          'shield_of_faith',
          'aid',
          'bless',
          'cure_wounds',
          'lesser_restoration'
        ]
      }
    });
  });

  it('reconciles the collection on a reload against the rules for the new sheet, and logs it in the turn', async () => {
    const fixture = await openSrd5eCharacters();
    const { commandBus, campaign, session, importTemplate, prepare, preparedIds, itemOf, grant } =
      fixture;
    const cleric = await importTemplate('briarbridge-cleric');

    await prepare(cleric, spell('bane'));
    await prepare(cleric, spell('command'));
    // A second suit of armor equipped before the rules existed, which no tool lets in now.
    const chainMail = await grant(cleric, 'chain_mail');
    fixture.db
      .prepare(
        `UPDATE owned_item_instances
         SET location = 'equipped', assignment_key = 'armor', created_at = '2999-01-01 00:00:00'
         WHERE id = ?`
      )
      .run(chainMail.id);

    // The player drops the Cleric to level 1, without a subclass.
    await editToLevelOne(fixture, cleric.id);
    const before = fixture.events().length;

    const { collectionReconciliation } = await commandBus.execute(
      new ReloadCharacterCommand(campaign, session, cleric.id, 'player')
    );

    // In order, by id: Aid and Lesser Restoration are level 2 spells, and of the six level 1
    // spells the first four stay.
    const levelTwo = (id: string) =>
      `${id} is a level 2 spell, and a level 1 Cleric has spell slots up to level 1`;
    const overLimit =
      'a level 1 Cleric prepares 4 spells of level 1 or higher, and 4 are prepared (bane, bless, command, cure_wounds); unprepare one first';
    const expected = {
      itemsMovedToCarried: [
        {
          itemInstanceId: chainMail.id,
          itemRef: { kind: 'item', id: 'chain_mail' },
          from: { location: 'equipped', assignmentKey: 'armor' },
          reason:
            'a character wears one suit of armor at a time, and chain_shirt is equipped; move it to carried first'
        }
      ],
      removedPreparedPowers: [
        { powerRef: spell('aid'), reason: levelTwo('aid') },
        { powerRef: spell('guiding_bolt'), reason: overLimit },
        { powerRef: spell('lesser_restoration'), reason: levelTwo('lesser_restoration') },
        { powerRef: spell('shield_of_faith'), reason: overLimit }
      ]
    };

    expect(collectionReconciliation).toEqual(expected);
    expect(await preparedIds(cleric)).toEqual(['bane', 'bless', 'command', 'cure_wounds']);
    expect((await itemOf(cleric, 'chain_mail')).location).toBe('carried');
    expect((await itemOf(cleric, 'chain_shirt')).location).toBe('equipped');
    expect(fixture.events().slice(before)).toEqual([
      { kind: 'character_reloaded', payload: { characterId: cleric.id }, turnId: 'turn_1' },
      {
        kind: 'owned_collection_reconciled',
        payload: { characterId: cleric.id, ...expected },
        turnId: 'turn_1'
      },
      expect.objectContaining({ kind: 'character_state_reconciled', turnId: 'turn_1' })
    ]);

    // A reload of the same sheet finds nothing to change, and logs no collection reconciliation.
    await commandBus.execute(new ReloadCharacterCommand(campaign, session, cleric.id, 'gm'));
    expect(
      fixture.events().filter((event) => event.kind === 'owned_collection_reconciled')
    ).toHaveLength(1);

    // Unpreparing makes room again.
    await commandBus.execute(
      new UnpreparePowerCommand(session, { owner: cleric, powerRef: spell('bane') })
    );
    await prepare(cleric, spell('guiding_bolt'));
  });

  it("compiles a reloaded character's derived state from its reconciled collection, not the sheet's seeds", async () => {
    const fixture = await openSrd5eCharacters();
    const { commandBus, campaign, session, importTemplate, prepare, preparedIds, items } = fixture;
    const characters = fixture.moduleRef.get(CharacterRepository);
    const cleric = await importTemplate('briarbridge-cleric');

    await prepare(cleric, spell('bane'));
    // The sheet's `equipped` and `preparedSpells` only seed a new character: the player edits
    // them, but the collection wears the Chain Shirt and the Shield.
    await editToLevelOne(fixture, cleric.id, 'chain_mail');

    await commandBus.execute(new ReloadCharacterCommand(campaign, session, cleric.id, 'player'));

    const equipped = (await items(cleric))
      .filter((item) => item.location === 'equipped')
      .map((item) => item.itemRef.id)
      .sort();
    expect(equipped).toEqual(['chain_shirt', 'mace', 'shield']);
    expect(await preparedIds(cleric)).toEqual(['bane', 'bless', 'cure_wounds', 'guiding_bolt']);
    // Chain Shirt 13, Dexterity 8 (-1), and the Shield's 2; the sheet's Chain Mail would be 18.
    expect(characters.get(cleric.id)?.derivedCache).toMatchObject({
      defense: { armorClass: 14 },
      spellcasting: { preparedSpells: ['bane', 'bless', 'cure_wounds', 'guiding_bolt'] }
    });
  });
});
