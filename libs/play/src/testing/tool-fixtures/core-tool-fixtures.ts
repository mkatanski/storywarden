import type { ToolFixture } from './types';

const characterSubject = { kind: 'character', id: 'pc-1' };
const goblinSubject = { kind: 'encounter_entity', id: 'goblin-1' };

const scene = {
  locationId: 'loc_gate',
  title: 'The Iron Gate',
  summary: 'Rain hammers the portcullis.',
  activeNpcIds: ['npc_warden'],
  openThreads: ['Who opened the gate?'],
  round: 0
};

const characterSummary = {
  id: 'pc-1',
  kind: 'pc',
  displayName: 'Aria',
  summary: ['Fighter 1']
};

function resolutionResult(
  kind: 'check' | 'save' | 'attack' | 'contest',
  profileId: string,
  target: Record<string, unknown>
) {
  return {
    kind,
    profileId,
    sourceOfResolution: 'rolled',
    rollVisibility: 'public',
    classification: 'success',
    appliedRollMode: 'normal',
    actorSubject: characterSubject,
    ...(kind === 'attack' || kind === 'contest' ? { opponentSubject: goblinSubject } : {}),
    rolls: [
      {
        notation: '1d20',
        seed: 7,
        rolls: [14],
        kept: [14],
        modifier: 3,
        total: 17,
        naturalD20: 14
      }
    ],
    modifiers: [{ label: 'Strength', value: 3, source: 'module_sheet' }],
    total: 17,
    target,
    specialFlags: []
  };
}

export const coreToolFixtures: Array<[string, ToolFixture]> = [
  [
    'roll_dice',
    {
      input: { notation: '2d6+1' },
      output: { notation: '2d6+1', seed: 42, rolls: [3, 5], modifier: 1, total: 9 }
    }
  ],
  [
    'lookup_rules',
    {
      input: { query: 'grapple' },
      output: {
        hits: [{ packId: 'pack-1', sectionId: 'grapple', title: 'Grapple', text: 'Grab a foe.' }]
      }
    }
  ],
  ['list_characters', { input: {}, output: { characters: [characterSummary] } }],
  [
    'export_character_yaml',
    { input: { characterId: 'pc-1' }, output: { filePath: '/tmp/campaign/pc-1.yaml' } }
  ],
  [
    'reload_character_yaml',
    {
      input: { characterId: 'pc-1' },
      output: { ok: true, itemsMovedToCarried: [], removedPreparedPowers: [] }
    }
  ],
  ['get_scene_state', { input: {}, output: scene }],
  [
    'update_scene_state',
    { input: { title: 'The Iron Gate', round: 0 }, output: { ok: true, scene } }
  ],
  ['save_checkpoint', { input: { label: 'before the gate' }, output: { checkpointId: 'cp_1' } }],
  [
    'load_checkpoint',
    {
      input: { checkpointId: 'cp_1' },
      output: {
        checkpoint: { party: [characterSummary], recap: 'Arrived.', recentDialogue: [], scene }
      }
    }
  ],
  [
    'resolve_check',
    {
      input: {
        profileId: 'ability_check',
        actorSubject: characterSubject,
        actor: { source: 'rolled' },
        target: { kind: 'dc', value: 12, visibility: 'public' }
      },
      output: resolutionResult('check', 'ability_check', {
        kind: 'dc',
        value: 12,
        visibility: 'public'
      })
    }
  ],
  [
    'resolve_save',
    {
      input: {
        profileId: 'saving_throw',
        actorSubject: characterSubject,
        actor: { source: 'rolled' },
        target: { kind: 'dc', value: 13, visibility: 'public' }
      },
      output: resolutionResult('save', 'saving_throw', {
        kind: 'dc',
        value: 13,
        visibility: 'public'
      })
    }
  ],
  [
    'resolve_attack',
    {
      input: {
        profileId: 'melee_attack',
        actorSubject: characterSubject,
        opponentSubject: goblinSubject,
        actor: { source: 'rolled' }
      },
      output: resolutionResult('attack', 'melee_attack', {
        kind: 'armor_class',
        value: 13,
        visibility: 'public'
      })
    }
  ],
  [
    'resolve_contest',
    {
      input: {
        profileId: 'grapple_contest',
        actorSubject: characterSubject,
        opponentSubject: goblinSubject,
        actor: { source: 'rolled' },
        opponent: { source: 'rolled' }
      },
      output: resolutionResult('contest', 'grapple_contest', {
        kind: 'opposed_total',
        participant: 'opponent',
        value: 11,
        visibility: 'public'
      })
    }
  ]
];
