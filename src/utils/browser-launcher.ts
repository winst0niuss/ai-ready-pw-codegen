import type { Browser, BrowserType } from 'playwright';

// Установленные браузеры, которые пробуем, если Chromium от Playwright не скачан
export const FALLBACK_CHANNELS = ['chrome', 'msedge'];

export interface LaunchOptions {
  channel?: string; // явный выбор через --channel — без перебора
  args?: string[];
}

export interface LaunchResult {
  browser: Browser;
  channel?: string; // undefined — запущен Chromium от Playwright
}

/** Ошибка Playwright «браузер для этой версии не скачан» */
export function isMissingExecutable(err: unknown): boolean {
  return err instanceof Error && err.message.includes("Executable doesn't exist");
}

/**
 * Запускает headed-браузер: явный канал, иначе Chromium от Playwright,
 * а если он не скачан — установленные Chrome, затем Edge.
 */
export async function launchBrowser(chromium: Pick<BrowserType, 'launch'>, options: LaunchOptions): Promise<LaunchResult> {
  const base = { headless: false, ...(options.args && { args: options.args }) };

  if (options.channel) {
    return { browser: await chromium.launch({ ...base, channel: options.channel }), channel: options.channel };
  }

  try {
    return { browser: await chromium.launch(base) };
  } catch (err) {
    if (!isMissingExecutable(err)) throw err;
    for (const channel of FALLBACK_CHANNELS) {
      try {
        return { browser: await chromium.launch({ ...base, channel }), channel };
      } catch {
        // Этого браузера нет — пробуем следующий
      }
    }
    // Ничего не нашлось — отдаём исходную ошибку, main подскажет, что установить
    throw err;
  }
}
