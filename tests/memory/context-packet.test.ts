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
      party: [{ id: 'pc_1', name: 'Nim', level: 1, hpCurrent: 10, hpMax: 10 }],
      recap: 'The party entered the ruin.',
      dialogue: ['u1', 'u2', 'u3', 'u4', 'u5', 'u6'],
      locale: 'pl',
      policySummary: {
        showDcs: false,
        failForward: 'soft',
        dmStyle: 'grim_focus'
      }
    });

    expect(packet.recentDialogue).toEqual(['u3', 'u4', 'u5', 'u6']);
    expect(packet.locale).toBe('pl');
    expect(packet.policy).toEqual({
      showDcs: false,
      failForward: 'soft',
      dmStyle: 'grim_focus'
    });
    expect(packet.scene.openThreads).toEqual(['find the bell']);
  });
});
