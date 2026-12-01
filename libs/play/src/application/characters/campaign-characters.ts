import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import {
  AnswerCreationStepCommand,
  CreateCharacterCommand,
  ExportCharacterCommand,
  ImportCharacterCommand,
  ListCharactersQuery,
  ReloadCharacterCommand,
  StartCharacterDraftCommand,
  type CharacterCreationDraft,
  type SuggestCharacterCreation
} from '@storywarden/characters';
import type { CampaignContext, SessionContext } from '@storywarden/shared/domain';
import type { CampaignCharacters } from '../api/handles.types';
import type { CharacterDraftView } from '../api/views.types';

/** The campaign whose characters a handle works on, and the session it records its events in. */
export type CampaignCharactersInput = {
  campaign: CampaignContext;
  /** Asks for a new draft's opening; without it a draft starts at the first step. */
  suggest: SuggestCharacterCreation | undefined;
  /**
   * The session every write records its events in, with the turn in progress at the moment of
   * each write; `null` before the campaign's first session.
   */
  session: SessionContext | null;
};

function toDraftView(draft: CharacterCreationDraft): CharacterDraftView {
  return {
    draftId: draft.draftId,
    currentStepId: draft.currentStepId,
    nextPrompt: draft.nextPrompt,
    options: draft.nextOptions
  };
}

/**
 * Hands out the character operations of a campaign, each a characters command or query the player
 * asks for. With a session, every write records its audit events; without one (before the first
 * session) nothing is written to the event log.
 */
@Injectable()
export class CharacterHandles {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus
  ) {}

  /** The `CampaignCharacters` handle of one campaign; it keeps the campaign's active draft. */
  forCampaign({ campaign, suggest, session }: CampaignCharactersInput): CampaignCharacters {
    const { commandBus, queryBus } = this;
    let activeDraft: CharacterCreationDraft | null = null;

    const firstCharacterId = async () =>
      (await queryBus.execute(new ListCharactersQuery(campaign, 'all'))).at(0)?.id;

    return {
      list: () => queryBus.execute(new ListCharactersQuery(campaign, 'all')),
      hasPlayableCharacter: async () =>
        (await queryBus.execute(new ListCharactersQuery(campaign, 'playable'))).length > 0,
      activeDraft: () => (activeDraft ? toDraftView(activeDraft) : null),
      importTemplate: async (templateId) => {
        const { characterId } = await commandBus.execute(
          new ImportCharacterCommand(campaign, session, templateId)
        );

        return { characterId };
      },
      startDraft: async (seedPrompt) => {
        const draft = await commandBus.execute(
          new StartCharacterDraftCommand(campaign, session, seedPrompt, suggest)
        );
        activeDraft = draft;

        return toDraftView(draft);
      },
      choose: async (selection) => {
        const stepId = activeDraft?.currentStepId;

        if (!activeDraft || !stepId) {
          return { ok: false, error: { kind: 'no_active_draft' } };
        }

        const next = await commandBus.execute(
          new AnswerCreationStepCommand(campaign, activeDraft, stepId, selection)
        );

        if (next.currentStepId) {
          activeDraft = next;

          return { ok: true, value: { status: 'continued', draft: toDraftView(next) } };
        }

        const { characterId } = await commandBus.execute(
          new CreateCharacterCommand(campaign, session, next)
        );
        activeDraft = null;

        return { ok: true, value: { status: 'completed', characterId } };
      },
      exportFirst: async () => {
        const characterId = await firstCharacterId();

        if (!characterId) {
          return { ok: false, error: { kind: 'no_characters' } };
        }

        const { filePath } = await commandBus.execute(
          new ExportCharacterCommand(campaign, session, characterId, 'player')
        );

        return { ok: true, value: { characterId, filePath } };
      },
      reloadFirst: async () => {
        const characterId = await firstCharacterId();

        if (!characterId) {
          return { ok: false, error: { kind: 'no_characters' } };
        }

        const { collectionReconciliation } = await commandBus.execute(
          new ReloadCharacterCommand(campaign, session, characterId, 'player')
        );

        const summaries = await queryBus.execute(new ListCharactersQuery(campaign, 'all'));
        const displayName =
          summaries.find((summary) => summary.id === characterId)?.displayName ?? characterId;

        return { ok: true, value: { characterId, displayName, ...collectionReconciliation } };
      }
    };
  }
}
