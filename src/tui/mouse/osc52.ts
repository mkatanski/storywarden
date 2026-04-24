const MAX_BYTES = 64 * 1024;

export function buildOsc52(text: string): string {
  let payload = text;
  const buffer = Buffer.from(text, 'utf8');
  if (buffer.byteLength > MAX_BYTES) {
    payload = buffer.subarray(0, MAX_BYTES).toString('utf8');
    if (payload.endsWith('\uFFFD')) {
      payload = payload.slice(0, -1);
    }
  }
  const base64 = Buffer.from(payload, 'utf8').toString('base64');
  return `\u001b]52;c;${base64}\u0007`;
}
