import { afterEach, describe, expect, it } from 'vitest';
import { createTestShell, run } from './helpers';
import { serveCmd } from '@shiro/commands/serve';
import { setPreviewUI } from '@shiro/preview-ui';
import { iframeServer } from '@shiro/iframe-server';

afterEach(() => { setPreviewUI(null); iframeServer.close(18088); });

describe('serve stop closes the preview (#177)', () => {
  it('waits for the desktop preview to close before returning', async () => {
    const { shell } = await createTestShell(); shell.commands.register(serveCmd);
    iframeServer.serve(18088, () => ({ body: 'hello' }));
    let closed = false;
    setPreviewUI({ open() {}, listening() {}, async close(port) {
      expect(port).toBe(18088);
      await new Promise(resolve => setTimeout(resolve, 20));
      closed = true;
    } });
    const result = await run(shell, 'serve stop 18088');
    expect(result.exitCode).toBe(0);
    expect(closed).toBe(true);
    expect(iframeServer.isPortInUse(18088)).toBe(false);
  });

  it('keeps the preview when requested while still stopping the server', async () => {
    const { shell } = await createTestShell(); shell.commands.register(serveCmd);
    iframeServer.serve(18088, () => ({ body: 'hello' }));
    let closed = false;
    setPreviewUI({ open() {}, listening() {}, close() { closed = true; } });
    expect((await run(shell, 'serve stop 18088 --keep-window')).exitCode).toBe(0);
    expect(closed).toBe(false);
    expect(iframeServer.isPortInUse(18088)).toBe(false);
  });
});
