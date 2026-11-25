import type { Message } from './hooks/use-messages.js';

export function buildDebugChatSamples(): Message[] {
  return [
    {
      id: crypto.randomUUID(),
      role: 'user',
      text: 'I steady my breathing and peer around the pillar, listening for voices.'
    },
    {
      id: crypto.randomUUID(),
      role: 'gm',
      text: [
        '## The Undercroft',
        '',
        'Two candles gutter on an altar of salt-streaked stone. A low *whisper* curls',
        'under the pews — not words, a shape of words.',
        '',
        '- The **brazier** on the left is cold; its iron lip is cracked.',
        '- A chalked sigil pulses faintly near your boot.',
        '',
        '**Roll Perception** (DC 13). Success reveals a seam in the flagstone.',
        '',
        '```text',
        'Area: 20ft radius · Light: dim · Cover: half (pillar)',
        '```'
      ].join('\n')
    },
    {
      id: crypto.randomUUID(),
      role: 'system',
      text: 'Rolled 1d20 + 3 → 17 (hidden). Result: success with cost — noticed, but at the price of a marked attention.'
    },
    {
      id: crypto.randomUUID(),
      role: 'user',
      text: '/rules cover'
    },
    {
      id: crypto.randomUUID(),
      role: 'system',
      text: [
        'Cover grants +2 AC and +2 Dexterity saves against effects that target a point',
        'you can see (half cover) or +5 and advantage on Dex saves (three-quarters cover).',
        'Total cover blocks the attack or effect entirely.'
      ].join('\n')
    },
    {
      id: crypto.randomUUID(),
      role: 'gm',
      text: [
        'The whisper quickens. A reedy voice, two pews down, says your **name** once.',
        'The candles bend toward it.',
        '',
        '> What do you do?'
      ].join('\n')
    },
    {
      id: crypto.randomUUID(),
      role: 'system',
      text: 'Error: policy file not found at .codex-dm-data/campaigns/example/policy/policy.v2.yaml'
    }
  ];
}
