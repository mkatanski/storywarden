import type { PlayMode } from '../../../core/types.js';

/** A `campaigns` row, as `get` and `list` return it. */
export type CampaignRecord = {
  id: string;
  name: string;
  playMode: PlayMode;
  systemModuleId: string;
  systemModuleVersion: string;
  locale: string;
  activePolicyVersion: number;
};
