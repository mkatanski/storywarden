import { vi, type Mock } from 'vitest';
import type {
  ActivePolicyView,
  CampaignCharacters,
  CampaignInfo,
  CampaignOnboarding,
  CampaignSummary,
  CharacterDraftView,
  CharacterSummary,
  CreateCampaignInput,
  ResumeOutcome,
  SessionHandle,
  SessionInfo,
  SessionPolicy,
  Storywarden,
  SystemSummary
} from '@storywarden/play';

/** Every method of `T` as a Vitest mock, declared as a property so tests can assert on it. */
type Fake<T> = {
  [K in keyof T]: T[K] extends (...args: never[]) => unknown ? Mock<T[K]> : T[K];
};

export type FakeCharacters = Fake<CampaignCharacters>;
export type FakePolicy = Fake<SessionPolicy>;
export type FakeSession = Omit<Fake<SessionHandle>, 'characters' | 'policy'> & {
  readonly characters: FakeCharacters;
  readonly policy: FakePolicy;
};
export type FakeOnboarding = Omit<Fake<CampaignOnboarding>, 'characters'> & {
  readonly characters: FakeCharacters;
};
export type FakeStorywarden = Fake<Storywarden>;

const EXAMPLE_FANTASY: SystemSummary = {
  id: 'example-fantasy',
  version: '0.2.0',
  displayName: 'Example Fantasy',
  defaultLocale: 'en',
  supportedLocales: ['en']
};
export const SRD5E_BASIC: SystemSummary = {
  id: 'srd5e-basic',
  version: '1.0.0',
  displayName: '5e SRD Basic',
  defaultLocale: 'en',
  supportedLocales: ['en', 'pl']
};

export const ACTIVE_POLICY: ActivePolicyView = {
  version: 2,
  enginePolicy: { locale: 'en', showDcs: true, allowHiddenRolls: false },
  policySummary: {
    version: 2,
    rollDisposition: 'standard',
    failForward: 'soft',
    informationGenerosity: 'medium',
    retreatSafetyValve: 'off',
    rewardCadence: 'standard',
    narrationDensity: 'balanced',
    npcWarmth: 'neutral',
    kidSafetyLevel: 'standard'
  }
};

export function fakeCampaign(overrides: Partial<CampaignInfo> = {}): CampaignInfo {
  return {
    id: 'campaign-1',
    name: 'Misty Vale',
    systemModuleId: EXAMPLE_FANTASY.id,
    systemModuleVersion: EXAMPLE_FANTASY.version,
    playMode: 'solo',
    ...overrides
  };
}

/**
 * Character operations that behave like the real ones: an import adds a playable character, and a
 * draft walks through the scripted prompts, completing into a character after the last one.
 */
export function createFakeCharacters(
  options: { characters?: CharacterSummary[]; draftPrompts?: Array<string | null> } = {}
): FakeCharacters {
  const characters: CharacterSummary[] = [...(options.characters ?? [])];
  const draftPrompts = options.draftPrompts ?? ['Scout or Hedge Mage?'];
  let draft: CharacterDraftView | null = null;
  let step = 0;

  function addCharacter(displayName: string): string {
    const id = `char-${String(characters.length + 1)}`;

    characters.push({ id, kind: 'pc', displayName, summary: ['Level 1'] });

    return id;
  }

  function draftAt(index: number): CharacterDraftView {
    return {
      draftId: 'draft-1',
      currentStepId: `step-${String(index)}`,
      nextPrompt: draftPrompts[index] ?? null,
      options: []
    };
  }

  return {
    list: vi.fn<CampaignCharacters['list']>(() => Promise.resolve([...characters])),
    hasPlayableCharacter: vi.fn<CampaignCharacters['hasPlayableCharacter']>(() =>
      Promise.resolve(characters.length > 0)
    ),
    activeDraft: vi.fn<CampaignCharacters['activeDraft']>(() => draft),
    importTemplate: vi.fn<CampaignCharacters['importTemplate']>((templateId) =>
      Promise.resolve({ characterId: addCharacter(templateId) })
    ),
    startDraft: vi.fn<CampaignCharacters['startDraft']>(() => {
      step = 0;
      draft = draftAt(step);

      return Promise.resolve(draft);
    }),
    choose: vi.fn<CampaignCharacters['choose']>((selection) => {
      if (!draft) {
        return Promise.resolve({ ok: false, error: { kind: 'no_active_draft' } });
      }

      step += 1;

      if (step >= draftPrompts.length) {
        draft = null;

        return Promise.resolve({
          ok: true,
          value: { status: 'completed', characterId: addCharacter(selection) }
        });
      }

      draft = draftAt(step);

      return Promise.resolve({ ok: true, value: { status: 'continued', draft } });
    }),
    exportFirst: vi.fn<CampaignCharacters['exportFirst']>(() => {
      const first = characters.at(0);

      return Promise.resolve(
        first
          ? { ok: true, value: { characterId: first.id, filePath: `/data/${first.id}.yaml` } }
          : { ok: false, error: { kind: 'no_characters' } }
      );
    }),
    reloadFirst: vi.fn<CampaignCharacters['reloadFirst']>(() => {
      const first = characters.at(0);

      return Promise.resolve(
        first
          ? {
              ok: true,
              value: {
                characterId: first.id,
                displayName: first.displayName,
                itemsMovedToCarried: [],
                removedPreparedPowers: []
              }
            }
          : { ok: false, error: { kind: 'no_characters' } }
      );
    })
  };
}

function createFakePolicy(): FakePolicy {
  return {
    show: vi.fn<SessionPolicy['show']>(() => Promise.resolve(ACTIVE_POLICY)),
    diff: vi.fn<SessionPolicy['diff']>(() =>
      Promise.resolve([{ path: 'tone.npcWarmth', from: 'neutral', to: 'warm' }])
    ),
    set: vi.fn<SessionPolicy['set']>(() => Promise.resolve({ version: 3 })),
    activate: vi.fn<SessionPolicy['activate']>((version) => Promise.resolve({ version }))
  };
}

export function createFakeSession(
  options: {
    campaign?: CampaignInfo;
    session?: SessionInfo;
    characters?: FakeCharacters;
    wrapUp?: string;
  } = {}
): FakeSession {
  return {
    campaign: options.campaign ?? fakeCampaign(),
    session: options.session ?? { id: 'session-1', title: 'Session 1' },
    characters:
      options.characters ??
      createFakeCharacters({
        characters: [
          { id: 'char-1', kind: 'pc', displayName: 'Mira', summary: ['Scout', 'Level 1'] }
        ]
      }),
    policy: createFakePolicy(),
    runGmTurn: vi.fn<SessionHandle['runGmTurn']>((text) =>
      Promise.resolve({ text: `GM: ${text}` })
    ),
    searchRules: vi.fn<SessionHandle['searchRules']>(() => Promise.resolve({ title: 'Grappling' })),
    saveCheckpoint: vi.fn<SessionHandle['saveCheckpoint']>((label) =>
      Promise.resolve({ id: 'checkpoint-1', label })
    ),
    getAudit: vi.fn<SessionHandle['getAudit']>(() => Promise.resolve([])),
    explainTurn: vi.fn<SessionHandle['explainTurn']>(() => Promise.resolve(null)),
    draftCampaign: vi.fn<SessionHandle['draftCampaign']>((theme) =>
      Promise.resolve({
        title: `Draft of ${theme}`,
        slug: 'draft',
        files: [],
        canonPromoted: false
      })
    ),
    end: vi.fn<SessionHandle['end']>(() =>
      Promise.resolve({
        kind: 'wrapped_up',
        wrapUp: { text: options.wrapUp ?? 'Wrap-up: The camp settles.' }
      })
    )
  };
}

/** An onboarding handle whose `startSession` opens `session` once a playable character exists. */
export function createFakeOnboarding(
  options: {
    campaign?: CampaignInfo;
    characters?: FakeCharacters;
    session?: FakeSession;
    opening?: string;
  } = {}
): FakeOnboarding {
  const campaign = options.campaign ?? fakeCampaign();
  const characters = options.characters ?? createFakeCharacters();
  const session = options.session ?? createFakeSession({ campaign, characters });

  return {
    campaign,
    characters,
    startSession: vi.fn<CampaignOnboarding['startSession']>(async () =>
      (await characters.hasPlayableCharacter())
        ? { ok: true, value: { session, opening: { text: options.opening ?? 'GM opening.' } } }
        : { ok: false, error: { kind: 'no_playable_character', campaignId: campaign.id } }
    )
  };
}

/**
 * What the fake's `createCampaign` answers: an error for a system it does not list or a blank name,
 * otherwise `onboarding` or a fresh onboarding for the new campaign, with the trimmed name.
 */
function createCampaignIn(
  systems: SystemSummary[],
  onboarding: FakeOnboarding | undefined,
  input: CreateCampaignInput
): Awaited<ReturnType<Storywarden['createCampaign']>> {
  const system = systems.find(
    (entry) => entry.id === input.systemId && entry.version === input.systemVersion
  );

  if (!system) {
    return {
      ok: false,
      error: {
        kind: 'system_not_installed',
        systemId: input.systemId,
        systemVersion: input.systemVersion
      }
    };
  }

  const name = input.name.trim();

  if (!name) {
    return { ok: false, error: { kind: 'empty_campaign_name' } };
  }

  return {
    ok: true,
    value:
      onboarding ??
      createFakeOnboarding({
        campaign: fakeCampaign({
          name,
          playMode: input.playMode,
          systemModuleId: system.id,
          systemModuleVersion: system.version
        })
      })
  };
}

/**
 * A facade over in-memory handles. `createCampaign` validates and trims the name like the real one
 * and returns `onboarding` (or a fresh onboarding for the new campaign); `resumeCampaign` answers from
 * `resumable` and reports every other id as not found; `endSessionWithoutWrapUp` ends the session
 * `openSessions` lists for the campaign once, and reports no open session for every other id.
 */
export function createFakeStorywarden(
  options: {
    systems?: SystemSummary[];
    campaigns?: CampaignSummary[];
    onboarding?: FakeOnboarding;
    resumable?: Record<string, ResumeOutcome>;
    openSessions?: Record<string, SessionInfo>;
  } = {}
): FakeStorywarden {
  const systems = options.systems ?? [EXAMPLE_FANTASY, SRD5E_BASIC];
  const openSessions = new Map(Object.entries(options.openSessions ?? {}));

  return {
    listSystems: vi.fn<Storywarden['listSystems']>(() => Promise.resolve(systems)),
    listCampaigns: vi.fn<Storywarden['listCampaigns']>(() =>
      Promise.resolve(options.campaigns ?? [])
    ),
    createCampaign: vi.fn<Storywarden['createCampaign']>((input) =>
      Promise.resolve(createCampaignIn(systems, options.onboarding, input))
    ),
    resumeCampaign: vi.fn<Storywarden['resumeCampaign']>((campaignId) => {
      const outcome = options.resumable?.[campaignId];

      return Promise.resolve(
        outcome
          ? { ok: true, value: outcome }
          : { ok: false, error: { kind: 'campaign_not_found', campaignId } }
      );
    }),
    endSessionWithoutWrapUp: vi.fn<Storywarden['endSessionWithoutWrapUp']>((campaignId) => {
      const session = openSessions.get(campaignId);

      openSessions.delete(campaignId);

      return Promise.resolve(
        session
          ? { ok: true, value: session }
          : { ok: false, error: { kind: 'no_open_session', campaignId } }
      );
    })
  };
}
