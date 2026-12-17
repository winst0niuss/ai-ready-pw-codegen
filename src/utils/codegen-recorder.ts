import type { Page } from 'playwright';

export interface CodegenEventSink {
  actionAdded: (page: Page, data: unknown, code: string) => void;
  actionUpdated: (page: Page, data: unknown, code: string) => void;
}

// Внутренний API Playwright, в типах его нет. В 1.64 _enableRecorder убрали,
// вместо него появился _startRecording с теми же событиями
interface CodegenContext {
  _startRecording?: (params: { language: string }, sink: CodegenEventSink) => Promise<void>;
  _enableRecorder?: (params: Record<string, string>, sink: CodegenEventSink) => Promise<void>;
}

/** Есть ли у контекста хотя бы один из двух вариантов API записи. */
export function hasCodegenApi(context: unknown): boolean {
  const { _startRecording, _enableRecorder } = context as CodegenContext;
  return typeof _startRecording === 'function' || typeof _enableRecorder === 'function';
}

/** Включает запись действий; выбирает API по его наличию, а не по номеру версии. */
export async function startCodegen(context: unknown, sink: CodegenEventSink): Promise<void> {
  const codegen = context as CodegenContext;
  if (codegen._startRecording) {
    await codegen._startRecording({ language: 'playwright-test' }, sink);
    return;
  }
  await codegen._enableRecorder!({ mode: 'recording', language: 'playwright-test', recorderMode: 'api' }, sink);
}
