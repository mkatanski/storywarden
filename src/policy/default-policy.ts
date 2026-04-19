export function buildDefaultCampaignPolicyFileContents(input: {
  locale: string;
  version: number;
}) {
  return `schemaVersion: 1
version: ${input.version}
engine:
  locale: ${input.locale}
  showDcs: false
  allowHiddenRolls: true
judgment:
  rollDisposition: standard
  failForward: off
  informationGenerosity: medium
  retreatSafetyValve: off
  rewardCadence: standard
tone:
  narrationDensity: balanced
  npcWarmth: neutral
  kidSafetyLevel: standard
`;
}
