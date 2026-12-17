export interface ConsoleLogEntry {
  level: 'log' | 'warn' | 'error' | 'info' | 'debug' | 'pageerror';
  text: string;
  timestamp: string;
  // Сколько раз сообщение повторилось; нет поля — один раз
  count?: number;
}

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TargetElementState {
  visible: boolean;
  enabled: boolean;
  editable?: boolean;
  checked?: boolean;
  focused: boolean;
  readOnly?: boolean;
}

export interface TargetComputedStyle {
  display: string;
  visibility: string;
  opacity: string;
  pointerEvents: string;
}

export interface TargetAncestor {
  tagName: string;
  id?: string;
  classes?: string;
  role?: string;
  testId?: string;
}

export interface TargetSnapshot {
  missing?: boolean;
  secret?: boolean; // password field — entered values are masked in the recording
  tagName?: string;
  role?: string;
  accessibleName?: string;
  text?: string;
  attributes?: Record<string, string>;
  boundingBox?: BoundingBox | null;
  inViewport?: boolean;
  state?: TargetElementState;
  computedStyle?: TargetComputedStyle;
  ancestors?: TargetAncestor[];
}

export interface SelectorCandidates {
  codegen: string;
  testId?: string;
  role?: { role: string; name?: string };
  label?: string;
  text?: string;
  placeholder?: string;
  css?: string;
  xpath?: string;
}

export interface FrameContext {
  path: string[];
  url: string;
  name?: string;
}

export interface NetworkRequest {
  url: string;
  method: string;
  status: number;
  duration: number;
  timestamp: string;
  requestBody?: unknown;
  responseBody?: unknown;
}

export interface RecordedAction {
  index: number;
  timestamp: string;
  url: string;
  action: {
    type: string;
    selector?: string;
    value?: string;
    key?: string;
    options?: string[];
    files?: string[];
    checked?: boolean;
    substring?: boolean;
    ariaSnapshot?: string;
    codegenCode?: string;
    position?: { x: number; y: number };
    modifiers?: number;
    button?: string;
    clickCount?: number;
  };
  target?: TargetSnapshot;
  selectors?: SelectorCandidates;
  frame?: FrameContext;
  accessibilityTree: unknown;
  screenshotFile: string | null;
  consoleLogs?: ConsoleLogEntry[];
  networkRequests?: NetworkRequest[];
}

export interface DomSnapshot {
  index: number;
  cleanedDom: string;
}

export interface SessionMetadata {
  startUrl: string;
  startedAt: string;
  endedAt: string;
  totalActions: number;
  browserType: string;
  // Фактический размер viewport; undefined, если замерить не удалось
  viewportSize?: { width: number; height: number };
  // true — размер задан через --viewport-size, false — зависел от окна
  viewportFixed: boolean;
  // Что должен проверить тест (--goal)
  goal?: string;
}

export interface RecorderOptions {
  outputDir: string;
  screenshots: boolean;
  viewport?: { width: number; height: number }; // undefined — окно на весь экран
  noArchive?: boolean;
  maxActions?: number;
  captureConsole?: boolean;
  captureNetwork?: boolean;
  screenshotQuality?: number; // 1-100, JPEG quality
  har?: boolean; // write full network.har via Playwright recordHar
  inspectorWindow?: boolean; // open the Playwright Inspector window (default true; unsupported with api mode since 1.63)
}

// Data from Playwright codegen eventSink
export interface CodegenActionData {
  frame: { pageGuid?: string; framePath: string[] };
  action: {
    name: string;
    selector?: string;
    url?: string;
    text?: string;
    key?: string;
    value?: string;
    options?: string[];
    files?: string[];
    checked?: boolean;
    substring?: boolean;
    ariaSnapshot?: string;
    modifiers?: number;
    button?: string;
    clickCount?: number;
    position?: { x: number; y: number };
    signals?: unknown[];
  };
  startTime?: number;
  committed?: boolean;
}
