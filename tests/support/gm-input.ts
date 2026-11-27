import { z } from 'zod';

const looseRecord = z.looseObject({});

/** The fields of the session packet that tests read; everything else passes through unchecked. */
const parsedContextPacketSchema = z.looseObject({
  recap: z.string(),
  recentDialogue: z.array(z.string()),
  scene: looseRecord,
  cadence: looseRecord,
  narrative: looseRecord,
  party: z.array(looseRecord),
  enginePolicy: looseRecord,
  policySummary: looseRecord
});

export type ParsedContextPacket = z.infer<typeof parsedContextPacketSchema>;

export type ParsedGmInput = {
  kind: 'turn' | 'lifecycle';
  /** The text after `Player input:` or `Lifecycle request:`. */
  request: string;
  lifecycleKind?: 'session_opening' | 'session_wrap_up';
  openingKind?: 'new_session' | 'resume';
  playMode: string;
  locale?: string;
  enginePolicy: Record<string, unknown>;
  policySummary: Record<string, unknown> & { version: number };
  packet: ParsedContextPacket;
};

const policySummarySchema = z.looseObject({ version: z.number() });
const lifecycleKindSchema = z.enum(['session_opening', 'session_wrap_up']);
const openingKindSchema = z.enum(['new_session', 'resume']);

const REPLY_TRAILER = '\n\nRespond as the GM in plain text.';

function notGmInput(reason: string, input: string): Error {
  return new Error(`Not a GM input (${reason}):\n${input}`);
}

function readLine(input: string, label: string): string | undefined {
  const prefix = `\n${label}: `;
  const start = input.indexOf(prefix);

  if (start === -1) {
    return undefined;
  }

  const valueStart = start + prefix.length;
  const end = input.indexOf('\n', valueStart);

  return input.slice(valueStart, end === -1 ? undefined : end);
}

/**
 * The JSON under a heading such as `Policy summary:`. `JSON.stringify(…, null, 2)` never emits a
 * blank line, so the section ends at the next one.
 */
function readJsonSection(input: string, heading: string): unknown {
  const prefix = `\n${heading}\n`;
  const start = input.indexOf(prefix);

  if (start === -1) {
    throw notGmInput(`missing "${heading}"`, input);
  }

  const bodyStart = start + prefix.length;
  const end = input.indexOf('\n\n', bodyStart);

  return JSON.parse(input.slice(bodyStart, end === -1 ? undefined : end));
}

function readRequest(input: string, heading: string): string {
  const prefix = `\n${heading}\n`;
  const start = input.indexOf(prefix);
  const end = input.lastIndexOf(REPLY_TRAILER);

  if (end < start) {
    throw notGmInput('missing the reply instructions', input);
  }

  return input.slice(start + prefix.length, end);
}

/**
 * Parses back the model input that `buildGmTurnInput` or `buildGmLifecycleInput` rendered, so a
 * scripted run can assert on the context the GM received. It cuts sections at the fixed headings
 * the builders write.
 */
export function parseGmInput(input: string): ParsedGmInput {
  const isTurn = input.includes('\nPlayer input:\n');

  if (!isTurn && !input.includes('\nLifecycle request:\n')) {
    throw notGmInput('no player input or lifecycle request', input);
  }

  const playMode = readLine(input, 'Session play mode');

  if (playMode === undefined) {
    throw notGmInput('missing "Session play mode"', input);
  }

  const locale = readLine(input, 'Session locale');
  const lifecycleKind = readLine(input, 'Lifecycle kind');
  const openingKind = readLine(input, 'Opening kind');

  return {
    kind: isTurn ? 'turn' : 'lifecycle',
    request: readRequest(input, isTurn ? 'Player input:' : 'Lifecycle request:'),
    ...(isTurn ? {} : { lifecycleKind: lifecycleKindSchema.parse(lifecycleKind) }),
    ...(openingKind === undefined ? {} : { openingKind: openingKindSchema.parse(openingKind) }),
    playMode,
    ...(locale === undefined ? {} : { locale }),
    enginePolicy: looseRecord.parse(readJsonSection(input, 'Runtime engine policy:')),
    policySummary: policySummarySchema.parse(readJsonSection(input, 'Policy summary:')),
    packet: parsedContextPacketSchema.parse(readJsonSection(input, 'Current session packet:'))
  };
}
