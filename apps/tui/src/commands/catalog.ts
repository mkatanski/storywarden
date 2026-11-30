import type { Phase } from '../controller/state';

export type CommandSuggestion = {
  name: string;
  summary: string;
  argsHint?: string;
};

export const COMMAND_CATALOG: Record<Phase, CommandSuggestion[]> = {
  idle: [
    { name: 'systems', summary: 'list installed system modules' },
    { name: 'campaign list', summary: 'show saved campaigns' },
    { name: 'campaign create', summary: 'start guided campaign onboarding' },
    {
      name: 'campaign resume',
      summary: 'reconnect to the latest open session or start a new one',
      argsHint: '<campaign-id>'
    },
    {
      name: 'campaign end-session',
      summary: "end a campaign's open session without a wrap-up",
      argsHint: '<campaign-id>'
    },
    { name: 'quit', summary: 'exit the session' }
  ],
  'campaign_create:system': [
    { name: 'systems', summary: 'list installed system modules' },
    { name: 'quit', summary: 'exit the session' }
  ],
  'campaign_create:name': [{ name: 'quit', summary: 'exit the session' }],
  'campaign_create:play_mode': [{ name: 'quit', summary: 'exit the session' }],
  'campaign_create:character': [
    {
      name: 'character create',
      summary: 'start a prompt-assisted character draft',
      argsHint: '<prompt>'
    },
    {
      name: 'character import',
      summary: 'copy a bundled or library template into the campaign',
      argsHint: '<template-id>'
    },
    {
      name: 'character choose',
      summary: 'apply the next character draft choice',
      argsHint: '<option-id>'
    },
    {
      name: 'campaign end-session',
      summary: "end this campaign's open session without a wrap-up, or the named campaign's",
      argsHint: '[<campaign-id>]'
    },
    { name: 'quit', summary: 'exit the session' }
  ],
  session: [
    { name: 'systems', summary: 'list installed system modules' },
    { name: 'campaign status', summary: 'show the active campaign and session' },
    {
      name: 'campaign end-session',
      summary:
        "run GM-guided wrap-up and close the active session, or end another campaign's open session",
      argsHint: '[<campaign-id>]'
    },
    {
      name: 'campaign draft',
      summary: 'draft a local campaign seed and promote it to canon',
      argsHint: '<theme>'
    },
    { name: 'character list', summary: 'show campaign character summaries' },
    {
      name: 'character import',
      summary: 'copy a bundled or library template into the campaign',
      argsHint: '<template-id>'
    },
    {
      name: 'character create',
      summary: 'start a prompt-assisted character draft',
      argsHint: '<prompt>'
    },
    {
      name: 'character choose',
      summary: 'apply the next character draft choice',
      argsHint: '<option-id>'
    },
    {
      name: 'character export',
      summary: 'write the first campaign character to YAML'
    },
    {
      name: 'character reload',
      summary: 'reload the exported YAML back into runtime state'
    },
    { name: 'rules', summary: 'search the local rules pack', argsHint: '<query>' },
    {
      name: 'checkpoint',
      summary: 'save a checkpoint snapshot to the local store',
      argsHint: '<label>'
    },
    { name: 'policy show', summary: 'display the active campaign policy' },
    {
      name: 'policy diff',
      summary: 'show field-level differences between policy versions',
      argsHint: '<from> <to>'
    },
    {
      name: 'policy set',
      summary: 'write the next draft policy version',
      argsHint: '<path> <value>'
    },
    {
      name: 'policy activate',
      summary: 'activate a policy version for the next turn',
      argsHint: '<version>'
    },
    {
      name: 'audit',
      summary: "show the current session's rolls and hidden mechanics, explained or not"
    },
    {
      name: 'explain-turn',
      summary: 'explain one recorded turn: its captured policy version, rolls and hidden mechanics',
      argsHint: '<turn-id|latest>'
    },
    { name: 'quit', summary: 'exit the session' }
  ]
};
