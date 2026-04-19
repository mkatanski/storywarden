import { describe, expect, it } from 'vitest';
import { buildContextPacket } from '../../src/memory/context-packet.js';

describe('buildContextPacket', () => {
  it('keeps recent dialogue bounded and includes active campaign threads', () => {
    const packet = buildContextPacket({
      rules: [{ title: 'Stealth', text: 'Use stealth when sneaking.' }],
      scene: {
        title: 'Sunken Hall',
        summary: 'Wet stone and broken statues.',
        locationId: 'hall',
        round: 0,
        activeNpcIds: ['npc_1'],
        openThreads: ['find the bell']
      },
      cadence: {
        activeEncounter: null,
        activeTravel: null,
        activeRest: null,
        elapsed: [],
        counters: []
      },
      party: [
        {
          id: 'pc_1',
          kind: 'player',
          displayName: 'Nim',
          summary: ['Scout', 'Road camp']
        }
      ],
      recap: 'The party entered the ruin.',
      dialogue: ['u1', 'u2', 'u3', 'u4', 'u5', 'u6'],
      enginePolicy: {
        locale: 'pl',
        showDcs: false,
        allowHiddenRolls: true
      },
      policySummary: {
        version: 2,
        rollDisposition: 'standard',
        failForward: 'soft',
        informationGenerosity: 'medium',
        retreatSafetyValve: 'soft',
        rewardCadence: 'standard',
        narrationDensity: 'rich',
        npcWarmth: 'warm',
        kidSafetyLevel: 'cautious'
      }
    });

    expect(packet.recentDialogue).toEqual(['u3', 'u4', 'u5', 'u6']);
    expect(packet.enginePolicy).toEqual({
      locale: 'pl',
      showDcs: false,
      allowHiddenRolls: true
    });
    expect(packet.policySummary).toEqual({
      version: 2,
      rollDisposition: 'standard',
      failForward: 'soft',
      informationGenerosity: 'medium',
      retreatSafetyValve: 'soft',
      rewardCadence: 'standard',
      narrationDensity: 'rich',
      npcWarmth: 'warm',
      kidSafetyLevel: 'cautious'
    });
    expect(packet.scene.openThreads).toEqual(['find the bell']);
  });

  it('keeps cadence separate from scene in the context packet', () => {
    const packet = buildContextPacket({
      rules: [],
      scene: {
        locationId: 'camp',
        title: 'At Camp',
        summary: 'Quiet.',
        activeNpcIds: [],
        openThreads: [],
        round: 0
      },
      cadence: {
        activeEncounter: {
          encounterId: 'enc_1',
          activeCombatantId: 'pc_1',
          activeTurnNumber: 1,
          primaryCounter: {
            counterKey: 'round',
            value: 1
          },
          combatants: [],
          activeCombatantSlots: []
        },
        activeTravel: null,
        activeRest: null,
        elapsed: [],
        counters: []
      },
      party: [],
      recap: '',
      dialogue: [],
      enginePolicy: {
        locale: 'en',
        showDcs: false,
        allowHiddenRolls: true
      },
      policySummary: {
        version: 1,
        rollDisposition: 'standard',
        failForward: 'soft',
        informationGenerosity: 'medium',
        retreatSafetyValve: 'soft',
        rewardCadence: 'standard',
        narrationDensity: 'balanced',
        npcWarmth: 'warm',
        kidSafetyLevel: 'cautious'
      }
    });

    expect(packet.scene.locationId).toBe('camp');
    expect(packet.cadence.activeEncounter?.encounterId).toBe('enc_1');
  });
});
