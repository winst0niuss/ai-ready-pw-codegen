import type { TargetSnapshot } from '../types';

export const SECRET_MASK = '***';

// Короче этого секрет заменяем только целиком: подстрока "123" испортила бы
// id и числа во всех телах запросов
const MIN_SUBSTRING_LENGTH = 4;

export const SECRET_BINDING = '__aiReadyPwReportSecret';

/**
 * Init-скрипт страницы. Очередь действий может отставать от пользователя на несколько
 * секунд, поэтому пароль узнаём не из неё, а в момент ввода:
 * - помечаем поле (JS-свойство, DOM приложения не меняется) — к моменту захвата
 *   «показать пароль» мог уже сменить type на text;
 * - сразу отправляем текущее значение в Node через binding.
 */
export const SECRET_MARKER_SCRIPT = `document.addEventListener('input', (e) => {
  const el = e.target;
  if (!el || el.tagName !== 'INPUT') return;
  if (String(el.type).toLowerCase() === 'password') el.__aiReadyPwSecret = true;
  if (!el.__aiReadyPwSecret) return;
  el.__aiReadyPwId = el.__aiReadyPwId || Math.random().toString(36).slice(2);
  if (typeof window.${SECRET_BINDING} === 'function') window.${SECRET_BINDING}(el.__aiReadyPwId, el.value);
}, true);`;

/** Поле пароля по снимку target (флаг secret ставит target-element). */
export function isSecretField(target: TargetSnapshot | null | undefined): boolean {
  return target?.secret === true;
}

/** Заменяет строковый литерал с секретом в сгенерированном коде: .fill('secret') → .fill('***'). */
export function maskSecretInCode(code: string, secret: string): string {
  const singleQuoted = `'${secret.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  const doubleQuoted = JSON.stringify(secret);
  return code
    .split(singleQuoted).join(`'${SECRET_MASK}'`)
    .split(doubleQuoted).join(`"${SECRET_MASK}"`);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Секрет как есть и во всех видах, в которых он попадает в URL, тело формы и JSON. */
function encodedForms(secret: string): string[] {
  return [...new Set([
    secret,
    encodeURIComponent(secret),
    // application/x-www-form-urlencoded: пробел → "+", "!" → "%21"
    new URLSearchParams({ v: secret }).toString().slice('v='.length),
    // Внутри JSON-строки: кавычки и обратные слэши экранированы
    JSON.stringify(secret).slice(1, -1),
  ])];
}

const byLengthDesc = (a: string, b: string) => b.length - a.length;

// Дальше слово не продолжается: "Summ" не должно портить "Summary"
const WORD_END = '(?![A-Za-z0-9])';
// Это не имя поля: в `password=…` и `"password":…` слово password — не секрет
const NOT_A_KEY = '(?!=|\\\\?"\\s*:)';
// Текстовое поле со значением в ariaSnapshot: `- textbox "Пароль": "123"`
const ARIA_TEXTBOX = /^(\s*- '?textbox(?: "(?:[^"\\]|\\.)*")?[^:\n]*: )("(?:[^"\\]|\\.)*"|[^"\n][^\n]*)$/gm;

/** Playwright берёт значение в кавычки, если оно похоже на число или содержит спецсимволы. */
function unquote(value: string): string {
  try {
    return String(value.startsWith('"') ? JSON.parse(value) : value);
  } catch {
    return value;
  }
}

/**
 * Хранит введённые в поля паролей значения и вычищает их из всего, что уходит в архив.
 * Ключ — поле или действие: при вводе значение растёт ("p", "pa", "pas"…), секрет —
 * последнее. Недонабранные ("admin" от "admin123") часто совпадают с обычными словами,
 * поэтому в содержимом страницы их не трогаем — чистим только в логах и сети.
 */
export class SecretRedactor {
  private secrets = new Map<string, string>();
  private typed = new Set<string>();

  remember(key: string, value: string): void {
    // Пустое значение (поле очистили) секрет не удаляет — он ещё может встретиться в
    // снимках, которые очередь обработает позже
    if (!value) return;
    this.secrets.set(key, value);
    this.typed.add(value);
  }

  has(key: string): boolean {
    return this.secrets.has(key);
  }

  /** Для содержимого страницы: действие, target, ARIA- и DOM-снимки. */
  redactString(text: string): string {
    let result = text;
    // Длинные первыми, чтобы секрет-префикс не разбил более длинный
    for (const secret of [...new Set(this.secrets.values())].sort(byLengthDesc)) {
      if (result === secret) return SECRET_MASK;
      if (secret.length >= MIN_SUBSTRING_LENGTH) result = this.replaceAll(result, secret, WORD_END);
    }
    // Целое значение поля прячем и короткое, и недонабранное: снимок мог быть снят посреди ввода
    return result.replace(ARIA_TEXTBOX, (line, prefix: string, value: string) =>
      this.typed.has(unquote(value)) || value === `"${SECRET_MASK}"` ? prefix + SECRET_MASK : line);
  }

  /** Адрес страницы: форма могла уйти через GET. Путь не трогаем — в /admin это не пароль. */
  redactUrl(url: string): string {
    const queryStart = url.search(/[?#]/);
    return queryStart === -1 ? url : url.slice(0, queryStart) + this.redactString(url.slice(queryStart));
  }

  /** Для логов и сети: вычищает и недонабранные значения — приложение могло их отправить. */
  redactTelemetry<T>(value: T): T {
    const current = new Set(this.secrets.values());
    const values = [...this.typed].sort(byLengthDesc);
    return this.mapStrings(value, (text) => {
      let result = text;
      for (const secret of values) {
        if (result === secret && (current.has(secret) || secret.length >= MIN_SUBSTRING_LENGTH)) return SECRET_MASK;
        if (secret.length < MIN_SUBSTRING_LENGTH) continue;
        result = this.replaceAll(result, secret, current.has(secret) ? '' : WORD_END + NOT_A_KEY);
      }
      return result;
    });
  }

  /** Рекурсивно чистит строки в JSON-подобном значении. */
  redact<T>(value: T): T {
    return this.mapStrings(value, (text) => this.redactString(text));
  }

  private replaceAll(text: string, secret: string, boundary: string): string {
    return encodedForms(secret).reduce(
      (result, form) => result.replace(new RegExp(escapeRegExp(form) + boundary, 'g'), SECRET_MASK),
      text,
    );
  }

  private mapStrings<T>(value: T, change: (text: string) => string): T {
    if (this.secrets.size === 0) return value;
    if (typeof value === 'string') return change(value) as T;
    if (Array.isArray(value)) return value.map((item) => this.mapStrings(item, change)) as T;
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, this.mapStrings(item, change)]),
      ) as T;
    }
    return value;
  }
}
