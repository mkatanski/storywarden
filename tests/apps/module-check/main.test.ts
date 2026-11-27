import { describe, it, vi } from 'vitest';
import { expect } from '../../support/expect.js';
import { main as runModuleCheckCli } from '#apps/module-check/main.js';

describe('module-check app', () => {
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
