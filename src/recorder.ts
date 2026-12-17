import type { Page, BrowserContext, ConsoleMessage, Frame, Request as PWRequest } from 'playwright';
import path from 'path';
import { CodegenActionData, ConsoleLogEntry, FrameContext, NetworkRequest, RecordedAction, SessionMetadata, RecorderOptions, TargetSnapshot } from './types';
import { getDomCleanerScript } from './snapshot/dom-cleaner';
import { captureAccessibilityTree } from './snapshot/accessibility';
import { captureTargetElement } from './snapshot/target-element';
import { normalizeCodegenData } from './utils/codegen-data';
import { SECRET_BINDING, SECRET_MARKER_SCRIPT, SECRET_MASK, SecretRedactor, isSecretField, maskSecretInCode } from './utils/secrets';
import { writeScreenshot } from './utils/fs-helpers';
import { JsonlWriter } from './utils/jsonl-writer';
import { withTimeout } from './utils/with-timeout';

function formatActionLine(
  index: number,
  actionData: CodegenActionData,
  target: TargetSnapshot | null,
  failed: boolean,
  maxActions?: number
): string {
  const num = String(index).padStart(3, '0');
  const indexPart = maxActions ? `${num}/${String(maxActions).padStart(3, '0')}` : num;
  const type = actionData.action.name.padEnd(10);

  let description = '';
  switch (actionData.action.name) {
    case 'navigate':
      description = actionData.action.url ?? actionData.action.selector ?? '';
      break;
    case 'fill':
    case 'select': {
      const name = target?.accessibleName || actionData.action.selector || '';
      const role = target?.role ? `${target.role} ` : '';
      const value = actionData.action.text ?? actionData.action.options?.join(', ');
      const val = value !== undefined ? ` = "${value}"` : '';
      description = `${role}"${name}"${val}`;
      break;
    }
    case 'press':
      description = actionData.action.key ?? '';
      break;
    default: {
      if (target?.accessibleName && target.role) {
        description = `${target.role} "${target.accessibleName}"`;
      } else {
        description = actionData.action.selector ?? '';
      }
    }
  }

  const warn = failed ? '  \x1b[33m⚠ capture failed\x1b[0m' : '';
  const color = failed ? '\x1b[33m' : '\x1b[32m';
  return `${color}[${indexPart}]\x1b[0m ${type} → ${description}${warn}`;
}

const QUEUE_DRAIN_TIMEOUT_MS = 5000;
const NETWORK_MAX_BODY_CHARS = 10 * 1024;
// Бюджет на один захват. Зависшая страница не должна вставлять очередь: лучше
// действие без снимка, чем потерянные из-за истёкшего QUEUE_DRAIN_TIMEOUT_MS действия
const CAPTURE_TIMEOUT_MS = 3000;

export class Recorder {
  private context: BrowserContext;
  private page: Page;
  private outputDir: string;
  private options: RecorderOptions;
  private actionIndex = 0;
  private startedAt: string;
  private startUrl: string;
  private actionQueue: Promise<void> = Promise.resolve();
  // For overwriting on actionUpdated (codegen merges keystrokes into fill)
  private lastActionIndex = 0;
  // JSONL written incrementally; only the last line is buffered for actionUpdated overwrite
  private actionsWriter: JsonlWriter;
  private snapshotsWriter: JsonlWriter;
  // Console logs accumulated between actions
  private pendingConsoleLogs: ConsoleLogEntry[] = [];
  // Network requests accumulated between actions
  private pendingNetworkPromises: Array<Promise<NetworkRequest | null>> = [];
  // Логи и сеть текущего действия: actionUpdated перезаписывает его строку целиком
  private actionConsoleLogs: ConsoleLogEntry[] = [];
  private actionNetworkRequests: NetworkRequest[] = [];
  // Tracks request start time + post body by request object identity
  private requestDataMap = new Map<PWRequest, { startTime: number; timestamp: string; postData?: string }>();
  // Callback to stop on max-actions
  private onMaxActionsReached?: () => void;
  private needsProtocolFallback: boolean;
  // Whether the current progress line has not been terminated with \n yet
  private progressLineActive = false;
  // Значения, введённые в поля паролей, — вычищаются из всего, что пишется на диск
  private redactor = new SecretRedactor();
  // Последний замер innerWidth/innerHeight — нужен, когда viewport не фиксирован
  private measuredViewport?: { width: number; height: number };

  constructor(context: BrowserContext, page: Page, startUrl: string, options: RecorderOptions, needsProtocolFallback = false) {
    this.context = context;
    this.page = page;
    this.outputDir = options.outputDir;
    this.options = options;
    this.startedAt = new Date().toISOString();
    this.startUrl = startUrl;
    this.needsProtocolFallback = needsProtocolFallback;
    this.actionsWriter = new JsonlWriter(path.join(this.outputDir, 'actions.jsonl'));
    this.snapshotsWriter = new JsonlWriter(path.join(this.outputDir, 'snapshots.jsonl'));
  }

  /** Terminates the pending progress line so other output starts on a fresh line. */
  private endProgressLine(): void {
    if (!this.progressLineActive) return;
    process.stdout.write('\n');
    this.progressLineActive = false;
  }

  async start(): Promise<void> {
    // Subscribe to console logs
    if (this.options.captureConsole !== false) {
      this.page.on('console', (msg: ConsoleMessage) => {
        this.pendingConsoleLogs.push({
          level: msg.type() as ConsoleLogEntry['level'],
          text: msg.text(),
          timestamp: new Date().toISOString(),
        });
      });
      this.page.on('pageerror', (error: Error) => {
        this.pendingConsoleLogs.push({
          level: 'pageerror',
          text: error.message,
          timestamp: new Date().toISOString(),
        });
      });
    }

    // Subscribe to XHR/fetch network requests
    if (this.options.captureNetwork !== false) {
      this.page.on('request', (request: PWRequest) => {
        const type = request.resourceType();
        if (type !== 'xhr' && type !== 'fetch') return;
        this.requestDataMap.set(request, {
          startTime: Date.now(),
          timestamp: new Date().toISOString(),
          postData: request.postData() ?? undefined,
        });
      });

      this.page.on('requestfailed', (request: PWRequest) => {
        this.requestDataMap.delete(request);
      });

      this.page.on('response', (response) => {
        const request = response.request();
        const type = request.resourceType();
        if (type !== 'xhr' && type !== 'fetch') return;

        const reqData = this.requestDataMap.get(request);
        this.requestDataMap.delete(request);

        const startTime = reqData?.startTime ?? Date.now();
        const timestamp = reqData?.timestamp ?? new Date().toISOString();

        let requestBody: unknown;
        if (reqData?.postData) {
          try { requestBody = JSON.parse(reqData.postData); }
          catch { requestBody = reqData.postData.slice(0, NETWORK_MAX_BODY_CHARS); }
        }

        const promise = (async (): Promise<NetworkRequest | null> => {
          let responseBody: unknown;
          try {
            const contentType = response.headers()['content-type'] ?? '';
            if (contentType.includes('json') || contentType.includes('text/')) {
              const text = await response.text();
              if (text.length <= NETWORK_MAX_BODY_CHARS) {
                try { responseBody = JSON.parse(text); } catch { responseBody = text; }
              } else {
                responseBody = `[truncated: ${text.length} chars]`;
              }
            }
          } catch { /* non-text or already consumed */ }

          return {
            url: request.url(),
            method: request.method(),
            status: response.status(),
            duration: Date.now() - startTime,
            timestamp,
            ...(requestBody !== undefined && { requestBody }),
            ...(responseBody !== undefined && { responseBody }),
          };
        })();

        this.pendingNetworkPromises.push(promise);
      });
    }

    // Страница сообщает значения полей паролей в момент ввода — см. SECRET_MARKER_SCRIPT
    await this.context.exposeBinding(SECRET_BINDING, (_source, fieldId: string, value: string) => {
      this.redactor.remember(`field:${fieldId}`, value);
    });
    await this.context.addInitScript(SECRET_MARKER_SCRIPT);

    // Launch codegen GUI inspector
    if (this.options.inspectorWindow !== false) {
      await (this.context as any)._enableRecorder({
        mode: 'recording',
        language: 'playwright-test',
      });
    }

    // Attach eventSink for action capture
    await (this.context as any)._enableRecorder(
      { mode: 'recording', language: 'playwright-test', recorderMode: 'api' },
      {
        actionAdded: (page: Page, data: unknown, code: string) => {
          this.enqueueAction(page, normalizeCodegenData(data), code, false);
        },
        actionUpdated: (page: Page, data: unknown, code: string) => {
          this.enqueueAction(page, normalizeCodegenData(data), code, true);
        },
      }
    );

    // Auto-detect protocol: try http first, fall back to https
    if (this.needsProtocolFallback) {
      try {
        await this.page.goto(`http://${this.startUrl}`, { waitUntil: 'domcontentloaded' });
        this.startUrl = `http://${this.startUrl}`;
      } catch {
        await this.page.goto(`https://${this.startUrl}`, { waitUntil: 'domcontentloaded' });
        this.startUrl = `https://${this.startUrl}`;
      }
    } else {
      await this.page.goto(this.startUrl, { waitUntil: 'domcontentloaded' });
    }
    await this.measureViewport();
  }

  /** Запоминает текущий размер viewport; ошибки (страница закрыта) игнорирует */
  private async measureViewport(): Promise<void> {
    if (this.options.viewport) return;
    try {
      this.measuredViewport = await withTimeout(
        this.page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight })),
        CAPTURE_TIMEOUT_MS,
        'viewport measure',
      );
    } catch {
      // Оставляем предыдущий замер
    }
  }

  /** Register callback to stop on max-actions */
  onStop(callback: () => void): void {
    this.onMaxActionsReached = callback;
  }

  /**
   * Walks framePath (an array of iframe selectors) and returns the target Frame.
   * Returns page for main-frame actions. On failure — graceful fallback to page.
   */
  private async resolveFrame(
    page: Page,
    data: CodegenActionData,
  ): Promise<{ frameContext?: FrameContext; executionContext: Page | Frame }> {
    const framePath = data.frame?.framePath;
    if (!framePath || framePath.length === 0) {
      return { executionContext: page };
    }

    // Honest walk: locator(sel).elementHandle() -> handle.contentFrame() for each level
    let current: Page | Frame = page;
    for (const sel of framePath) {
      try {
        const handle = await current.locator(sel).first().elementHandle({ timeout: 1000 });
        if (!handle) {
          return { executionContext: page };
        }
        const child = await handle.contentFrame();
        await handle.dispose().catch(() => {});
        if (!child) {
          return { executionContext: page };
        }
        current = child;
      } catch {
        return { executionContext: page };
      }
    }

    const frame = current as Frame;
    let frameUrl = '';
    try {
      frameUrl = frame.url();
    } catch {
      frameUrl = '';
    }
    let frameName: string | undefined;
    try {
      frameName = frame.name() || undefined;
    } catch {
      frameName = undefined;
    }

    return {
      frameContext: {
        path: framePath,
        url: frameUrl,
        ...(frameName ? { name: frameName } : {}),
      },
      executionContext: frame,
    };
  }

  private async drainNetworkRequests(): Promise<NetworkRequest[]> {
    if (this.pendingNetworkPromises.length === 0) return [];
    const promises = [...this.pendingNetworkPromises];
    this.pendingNetworkPromises = [];
    const withTimeout = promises.map((p) =>
      Promise.race([
        p.catch(() => null),
        new Promise<null>((r) => setTimeout(() => r(null), 500)),
      ])
    );
    const results = await Promise.all(withTimeout);
    return results.filter((r): r is NetworkRequest => r !== null);
  }

  private enqueueAction(page: Page, data: CodegenActionData, code: string, isUpdate: boolean): void {
    // .catch обязателен: без него первая же ошибка превращает actionQueue в
    // отклонённый промис, и все последующие действия молча не обрабатываются
    this.actionQueue = this.actionQueue.then(() =>
      this.processAction(page, data, code, isUpdate).catch((err) => {
        this.endProgressLine();
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`\x1b[33m⚠ Action #${this.actionIndex} not recorded: ${message}\x1b[0m`);
      })
    );
  }

  private async processAction(
    page: Page,
    data: CodegenActionData,
    code: string,
    isUpdate: boolean,
  ): Promise<void> {
    const actionName = data.action.name;

    // On update (actionUpdated) — overwrite the last action
    let index: number;
    if (isUpdate && this.lastActionIndex > 0) {
      index = this.lastActionIndex;
    } else {
      this.actionIndex++;
      index = this.actionIndex;
      this.actionConsoleLogs = [];
      this.actionNetworkRequests = [];
    }
    this.lastActionIndex = index;

    const paddedIndex = String(index).padStart(3, '0');
    const timestamp = new Date().toISOString();

    let url: string;
    try {
      url = page.url();
    } catch {
      url = this.startUrl;
    }

    const selector = data.action.selector || '';

    // Wait for DOM stabilization
    try {
      await page.waitForTimeout(100);
    } catch {
      // Page may have been closed
    }

    // Resolve frame (if the action happened inside an iframe)
    const { frameContext, executionContext } = await withTimeout(
      this.resolveFrame(page, data),
      CAPTURE_TIMEOUT_MS,
      'frame resolution',
    ).catch(() => ({ frameContext: undefined, executionContext: page as Page | Frame }));

    // Capture target + selectors (skipped for actions without a selector, e.g. navigate)
    let targetResult: Awaited<ReturnType<typeof captureTargetElement>> | null = null;
    if (selector) {
      try {
        targetResult = await withTimeout(
          captureTargetElement(executionContext, selector),
          CAPTURE_TIMEOUT_MS,
          'target element',
        );
      } catch {
        targetResult = null;
      }
    }

    // Поле пароля: значение маскируется в самом действии, а redactor чистит его
    // из снимков, логов и сети
    const isSecret =
      data.action.name === 'fill' &&
      (isSecretField(targetResult?.target) || this.redactor.has(`action:${index}`));
    if (isSecret && data.action.text) {
      // Запасной путь, если binding не сработал (например, страница без init-скрипта)
      this.redactor.remember(`action:${index}`, data.action.text);
    }

    // Capture snapshots
    let accessibilityTree: unknown = null;
    let cleanedDom = '';
    let hasFailed = false;

    try {
      // a11y snapshot is taken from page (Playwright Frame has no accessibility API)
      accessibilityTree = await withTimeout(captureAccessibilityTree(page), CAPTURE_TIMEOUT_MS, 'accessibility snapshot');
    } catch {
      accessibilityTree = { error: 'failed to capture' };
      hasFailed = true;
    }

    try {
      // DOM cleaner runs inside the resolved frame's context
      cleanedDom = await withTimeout(
        executionContext.evaluate(getDomCleanerScript()),
        CAPTURE_TIMEOUT_MS,
        'DOM snapshot',
      );
    } catch {
      cleanedDom = '<error>failed to capture DOM</error>';
      hasFailed = true;
    }

    // Screenshot
    let screenshotFile: string | null = null;
    if (this.options.screenshots) {
      try {
        const screenshotPath = path.join(this.outputDir, 'screenshots', `${paddedIndex}-${actionName}.jpg`);
        // Playwright по умолчанию ждёт 30 с — это дольше, чем весь бюджет финализации
        const buffer = await withTimeout(
          page.screenshot({
            fullPage: false,
            type: 'jpeg',
            quality: this.options.screenshotQuality ?? 80,
            timeout: CAPTURE_TIMEOUT_MS,
          }),
          CAPTURE_TIMEOUT_MS + 500,
          'screenshot',
        );
        await writeScreenshot(screenshotPath, buffer);
        screenshotFile = `screenshots/${paddedIndex}-${actionName}.jpg`;
      } catch {
        hasFailed = true;
      }
    }

    // Всё накопленное с прошлого прохода добавляется к действию. Чистим от секретов
    // сразу: redactor помнит только последнее значение поля
    this.actionConsoleLogs.push(...this.redactor.redact(this.pendingConsoleLogs));
    this.pendingConsoleLogs = [];
    this.actionNetworkRequests.push(...this.redactor.redact(await this.drainNetworkRequests()));

    // И повторно перед записью: пароль мог стать известен позже
    const consoleLogs = this.redactor.redact(this.actionConsoleLogs);
    const networkRequests = this.redactor.redact(this.actionNetworkRequests);

    const secretText = isSecret ? data.action.text : undefined;
    // fill/assertText присылают text, assertValue — value
    const value = data.action.text ?? data.action.value;

    const action: RecordedAction = {
      index,
      timestamp,
      url,
      action: {
        type: actionName,
        ...(selector && { selector }),
        // redactString — на случай, если target не захвачен, а binding секрет уже сообщил
        ...(value !== undefined && { value: secretText ? SECRET_MASK : this.redactor.redactString(value) }),
        ...(data.action.key !== undefined && { key: data.action.key }),
        ...(data.action.options && { options: data.action.options }),
        ...(data.action.files && { files: data.action.files }),
        ...(data.action.checked !== undefined && { checked: data.action.checked }),
        ...(data.action.substring !== undefined && { substring: data.action.substring }),
        // Codegen прикладывает ariaSnapshot и к обычным действиям — это дубль accessibilityTree,
        // в запись берём только ожидаемый снимок проверки
        ...(actionName === 'assertSnapshot' && data.action.ariaSnapshot !== undefined && {
          ariaSnapshot: this.redactor.redactString(data.action.ariaSnapshot),
        }),
        codegenCode: this.redactor.redactString(secretText ? maskSecretInCode(code, secretText) : code),
        ...(data.action.position && { position: data.action.position }),
        ...(data.action.modifiers !== undefined && { modifiers: data.action.modifiers }),
        ...(data.action.button !== undefined && { button: data.action.button }),
        ...(data.action.clickCount !== undefined && { clickCount: data.action.clickCount }),
      },
      ...(targetResult && { target: this.redactor.redact(targetResult.target), selectors: targetResult.selectors }),
      ...(frameContext && { frame: frameContext }),
      accessibilityTree: this.redactor.redact(accessibilityTree),
      screenshotFile,
      ...(consoleLogs.length > 0 && { consoleLogs }),
      ...(networkRequests.length > 0 && { networkRequests }),
    };

    const snapshot = {
      index,
      cleanedDom: this.redactor.redactString(cleanedDom),
    };

    // Written straight to disk; the writer keeps only this line buffered so that
    // a following actionUpdated can still overwrite it
    await this.actionsWriter.write(index, JSON.stringify(action));
    await this.snapshotsWriter.write(index, JSON.stringify(snapshot));

    // Human-readable progress line
    // Never write \n immediately — commit the previous line only when a new action starts.
    // This allows overwriting the line on actionUpdated, including the first character of a fill.
    const displayData = secretText ? { ...data, action: { ...data.action, text: SECRET_MASK } } : data;
    const line = formatActionLine(index, displayData, targetResult?.target ?? null, hasFailed, this.options.maxActions);
    if (isUpdate) {
      process.stdout.write(`\x1b[2K\r${line}`);
    } else {
      if (this.progressLineActive) {
        process.stdout.write('\n');
      }
      process.stdout.write(line);
    }
    this.progressLineActive = true;

    // Stop on max-actions
    if (this.options.maxActions && this.actionIndex >= this.options.maxActions) {
      this.endProgressLine();
      console.log(`⏹  Limit reached: ${this.options.maxActions} actions recorded. Stopping...`);
      this.onMaxActionsReached?.();
    }
  }

  async finalize(): Promise<SessionMetadata> {
    // Окно могли изменить по ходу записи — перезамеряем, пока страница жива
    if (!this.page.isClosed()) await this.measureViewport();

    // Wait for queue to drain, but no longer than timeout
    let queueDrained = false;
    await Promise.race([
      this.actionQueue.then(() => { queueDrained = true; }),
      new Promise((resolve) => setTimeout(resolve, QUEUE_DRAIN_TIMEOUT_MS)),
    ]);
    if (!queueDrained) {
      console.warn(`\n⚠ Action queue did not drain in ${QUEUE_DRAIN_TIMEOUT_MS / 1000}s — last action(s) may be missing from output`);
    }

    // Flush the progress line if it was left without a trailing \n (e.g. last action was a fill)
    this.endProgressLine();

    // Flush the buffered last line of each JSONL file (earlier lines are already on disk)
    try {
      const { staleUpdates } = await this.actionsWriter.close();
      await this.snapshotsWriter.close();
      if (staleUpdates > 0) {
        console.warn(`⚠ ${staleUpdates} late action update(s) arrived after the line was written — ignored`);
      }
    } catch (err) {
      console.warn(`⚠ Failed to flush output files: ${err instanceof Error ? err.message : err}`);
    }

    const metadata: SessionMetadata = {
      startUrl: this.startUrl,
      startedAt: this.startedAt,
      endedAt: new Date().toISOString(),
      totalActions: this.actionIndex,
      browserType: 'chromium',
      viewportSize: this.options.viewport ?? this.measuredViewport,
      viewportFixed: !!this.options.viewport,
    };

    console.log('');
    console.log(`🎬 Recorded ${this.actionIndex} actions`);
    return metadata;
  }
}
