export type UseCaseResult<T, E extends { kind: string }> =
  { ok: true; value: T } | { ok: false; error: E };

export type SystemNotInstalled = {
  kind: 'system_not_installed';
  systemId: string;
  systemVersion: string;
};
export type EmptyCampaignName = { kind: 'empty_campaign_name' };
export type CampaignNotFound = { kind: 'campaign_not_found'; campaignId: string };
export type NoPlayableCharacter = { kind: 'no_playable_character'; campaignId: string };
export type NoActiveDraft = { kind: 'no_active_draft' };
export type NoCharacters = { kind: 'no_characters' };
export type NoOpenSession = { kind: 'no_open_session'; campaignId: string };
