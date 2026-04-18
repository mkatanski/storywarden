export type CharacterCreationDraft = {
  draftId: string;
  sheet: Record<string, unknown>;
  currentStepId: string | null;
  completedStepIds: string[];
  nextPrompt: string | null;
};
