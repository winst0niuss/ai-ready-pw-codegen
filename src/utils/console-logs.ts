import type { ConsoleLogEntry } from '../types';

const MAX_TEXT_CHARS = 2000;

/** Сворачивает повторы в одну запись со счётчиком и обрезает длинный текст: одна ошибка может прийти сотни раз. */
export function collapseConsoleLogs(logs: ConsoleLogEntry[]): ConsoleLogEntry[] {
  const unique = new Map<string, ConsoleLogEntry>();
  for (const log of logs) {
    const key = `${log.level}:${log.text}`;
    const seen = unique.get(key);
    if (seen) {
      seen.count = (seen.count ?? 1) + 1;
    } else {
      unique.set(key, { ...log });
    }
  }
  return [...unique.values()].map((log) => log.text.length <= MAX_TEXT_CHARS ? log : {
    ...log,
    text: `${log.text.slice(0, MAX_TEXT_CHARS)}… [truncated: ${log.text.length} chars]`,
  });
}
