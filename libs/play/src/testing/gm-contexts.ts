import type { GmLifecycleContext, GmRunContext } from '../application/live-session/gm/gm.types';

/** A GM turn context with every section filled, for tests of the GM input and session. */
export const baseGmRunContext: GmRunContext = {
  sessionId: 'session-1',
  playMode: 'solo',
  checkpointLabels: ['before-bridge'],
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
  },
  promptBundle: {
    gm_contract: 'Campaign override contract fragment.',
    gm_narration: 'Narration fragment for atmospheric pacing.',
    rules_rulings: 'Rules fragment for fair adjudication.'
  },
  resolutionProfiles: [
    {
      id: 'saving_throw',
      kind: 'save',
      parameters: [
        {
          name: 'ability',
          kind: 'enum',
          values: ['strength', 'wisdom'],
          description: 'the ability of the saving throw'
        }
      ]
    },
    { id: 'weapon_attack', kind: 'attack' }
  ],
  contextPacket: {
    rules: [{ title: 'Rule', text: 'Always roll openly unless the table agrees otherwise.' }],
    scene: {
      locationId: 'bridge',
      title: 'Collapsed Bridge',
      summary: 'Rain lashes the ruined stone arches.',
      activeNpcIds: ['warden'],
      openThreads: ['cross the ravine'],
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
    narrative: {
      relationships: [],
      consequences: [],
      threads: [
        {
          id: 'thread-1',
          kind: 'bridge_tension',
          title: 'The bridge debt',
          subjectRefKind: 'character',
          subjectRefId: 'pc_1',
          targetRefKind: 'npc',
          targetRefId: 'warden',
          summary: 'The warden expects the bridge toll to be paid.',
          visibility: 'public',
          promotion: 'gm_context',
          status: 'open'
        }
      ],
      promotedContext: [
        {
          stateId: 'thread-1',
          stateType: 'thread',
          kind: 'bridge_tension',
          summary: 'The warden expects the bridge toll to be paid.',
          visibility: 'public',
          promotion: 'gm_context'
        }
      ]
    },
    party: [],
    recap: 'The party tracked the smugglers to the ravine.',
    recentDialogue: ['Player: I test the old rope.'],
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
  }
};

/** The lifecycle counterpart of `baseGmRunContext`: a resumed session opening. */
export const baseGmLifecycleContext: GmLifecycleContext = {
  sessionId: 'session-1',
  lifecycleKind: 'session_opening',
  openingKind: 'resume',
  playMode: 'solo',
  checkpointLabels: [],
  enginePolicy: baseGmRunContext.enginePolicy,
  policySummary: baseGmRunContext.policySummary,
  promptBundle: {
    ...baseGmRunContext.promptBundle,
    session_opening: 'Start the session with a short recap and clear next pressure.'
  },
  resolutionProfiles: baseGmRunContext.resolutionProfiles,
  contextPacket: baseGmRunContext.contextPacket
};
