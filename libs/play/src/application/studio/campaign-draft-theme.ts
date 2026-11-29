/**
 * The theme a campaign draft is asked for, trimmed. A blank theme asks for nothing, so the brief
 * and the submission refuse it, whichever client sends it.
 */
export function requireDraftTheme(theme: string): string {
  const trimmed = theme.trim();

  if (!trimmed) {
    throw new Error('Campaign draft theme cannot be blank');
  }

  return trimmed;
}
