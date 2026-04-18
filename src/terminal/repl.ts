import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';

export async function startRepl(onLine: (line: string) => Promise<string>) {
  const rl = readline.createInterface({ input, output });

  while (true) {
    const line = await rl.question('> ');

    if (line === '/quit') {
      rl.close();
      return;
    }

    const response = await onLine(line);
    output.write(`${response}\n`);
  }
}
