import { describe, it, expect, vi } from 'vitest';
import { launchBrowser, isMissingExecutable } from '../utils/browser-launcher';

const missing = () => new Error("browserType.launch: Executable doesn't exist at C:\\ms-playwright\\chromium-1234\\chrome.exe");
const fakeBrowser = { fake: true } as any;

// Фейковый chromium: каналы из available запускаются, остальные падают
function fakeChromium(available: Array<string | undefined>) {
  return {
    launch: vi.fn(async (opts: { channel?: string }) => {
      if (available.includes(opts.channel)) return fakeBrowser;
      throw opts.channel ? new Error(`Chromium distribution '${opts.channel}' is not found`) : missing();
    }),
  };
}

describe('isMissingExecutable', () => {
  it('detects missing Playwright browser', () => {
    expect(isMissingExecutable(missing())).toBe(true);
  });

  it('ignores other errors', () => {
    expect(isMissingExecutable(new Error('boom'))).toBe(false);
    expect(isMissingExecutable('Executable doesn\'t exist')).toBe(false);
  });
});

describe('launchBrowser', () => {
  it('uses bundled Chromium when it is installed', async () => {
    const chromium = fakeChromium([undefined]);
    const result = await launchBrowser(chromium, {});
    expect(result).toEqual({ browser: fakeBrowser });
    expect(chromium.launch).toHaveBeenCalledTimes(1);
  });

  it('falls back to installed Chrome when bundled Chromium is missing', async () => {
    const chromium = fakeChromium(['chrome']);
    const result = await launchBrowser(chromium, { args: ['--start-maximized'] });
    expect(result.channel).toBe('chrome');
    expect(chromium.launch).toHaveBeenLastCalledWith({ headless: false, args: ['--start-maximized'], channel: 'chrome' });
  });

  it('falls back to Edge when Chrome is not installed', async () => {
    const chromium = fakeChromium(['msedge']);
    const result = await launchBrowser(chromium, {});
    expect(result.channel).toBe('msedge');
  });

  it('rethrows the original error when nothing is installed', async () => {
    const chromium = fakeChromium([]);
    await expect(launchBrowser(chromium, {})).rejects.toThrow(/Executable doesn't exist/);
  });

  it('does not fall back on unrelated launch errors', async () => {
    const chromium = { launch: vi.fn(async () => { throw new Error('boom'); }) };
    await expect(launchBrowser(chromium, {})).rejects.toThrow('boom');
    expect(chromium.launch).toHaveBeenCalledTimes(1);
  });

  it('launches only the explicit channel', async () => {
    const chromium = fakeChromium(['msedge']);
    await expect(launchBrowser(chromium, { channel: 'chrome' })).rejects.toThrow(/'chrome' is not found/);
    expect(chromium.launch).toHaveBeenCalledTimes(1);
  });
});
