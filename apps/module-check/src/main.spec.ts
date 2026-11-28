import { afterEach, beforeEach, describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { main as runModuleCheckCli } from './main';

describe('module-check app', () => {
  const originalExitCode = process.exitCode;

  beforeEach(() => {
    process.exitCode = undefined;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = originalExitCode;
  });

  it('checks a module of the workspace systems folder', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    await runModuleCheckCli(['reference-adventure@0.1.0']);

    expect(logSpy).toHaveBeenCalledWith('OK reference-adventure@0.1.0');
  });

  it('checks every installed module without a target', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    await runModuleCheckCli([]);

    expect(logSpy).toHaveBeenCalledWith(
      'OK dnd5e-basic@1.0.0, example-fantasy@0.2.0, reference-adventure@0.1.0'
    );
    expect(process.exitCode).toBeUndefined();
  });

  it('reads the target after --, as npm and Nx pass it on', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    await runModuleCheckCli(['--', 'reference-adventure@0.1.0']);

    expect(logSpy).toHaveBeenCalledWith('OK reference-adventure@0.1.0');
  });

  it('normalizes malformed CLI target input', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await runModuleCheckCli(['example-fantasy@']);

    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('module_target_invalid'));
    expect(process.exitCode).toBe(1);
  });

  it('reports an option as an invalid target, in its own words', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await runModuleCheckCli(['--strict']);

    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining(
        "module_target_invalid: Unknown option '--strict'. module-check takes one optional argument, <system-id>[@<version>]."
      )
    );
    expect(process.exitCode).toBe(1);
  });

  it('refuses an option after a valid target, and checks nothing', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await runModuleCheckCli(['reference-adventure@0.1.0', '--foo']);

    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining("module_target_invalid: Unknown option '--foo'.")
    );
    expect(logSpy).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('reports a target that names no installed module', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await runModuleCheckCli(['missing-system@1.0.0']);

    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('module_not_found: No installed module matched missing-system@1.0.0')
    );
    expect(process.exitCode).toBe(1);
  });
});
