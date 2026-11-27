import { describe, it, vi } from 'vitest';
import { expect } from '../../support/expect.js';
import { main as runModuleCheckCli } from '#apps/module-check/main.js';

describe('module-check app', () => {
  it('checks a module of the workspace systems folder', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    await runModuleCheckCli(['reference-adventure@0.1.0']);

    expect(logSpy).toHaveBeenCalledWith('OK reference-adventure@0.1.0');

    logSpy.mockRestore();
  });

  it('normalizes malformed CLI target input', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const originalExitCode = process.exitCode;
    process.exitCode = undefined;

    await runModuleCheckCli(['example-fantasy@']);

    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('module_target_invalid'));
    expect(process.exitCode).toBe(1);

    errorSpy.mockRestore();
    process.exitCode = originalExitCode;
  });
});
