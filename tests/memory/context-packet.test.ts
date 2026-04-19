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
});
