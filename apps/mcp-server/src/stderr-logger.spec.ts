import { afterEach, describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { StderrLogger } from './stderr-logger';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('StderrLogger', () => {
  it('writes every level to stderr and nothing to stdout, which carries the protocol', () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const logger = new StderrLogger({ colors: false });

    logger.log('booted', 'Probe');
    logger.warn('slow', 'Probe');
    logger.error('failed', undefined, 'Probe');

    expect(stdout).not.toHaveBeenCalled();
    expect(stderr.mock.calls.map(([line]) => String(line))).toEqual([
      expect.stringContaining('LOG [Probe] booted'),
      expect.stringContaining('WARN [Probe] slow'),
      expect.stringContaining('ERROR [Probe] failed')
    ]);
  });
});
