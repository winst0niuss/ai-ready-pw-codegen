import { describe, expect, it, vi } from 'vitest';
import { hasCodegenApi, startCodegen } from '../utils/codegen-recorder';

const sink = { actionAdded: () => {}, actionUpdated: () => {} };

describe('startCodegen', () => {
  it('uses _startRecording when it exists (Playwright ≥1.64)', async () => {
    const context = { _startRecording: vi.fn(async () => {}) };

    expect(hasCodegenApi(context)).toBe(true);
    await startCodegen(context, sink);

    // Параметры проверяет схема Playwright: ничего, кроме language, передавать нельзя
    expect(context._startRecording).toHaveBeenCalledWith({ language: 'playwright-test' }, sink);
  });

  it('uses _enableRecorder in api mode on older versions', async () => {
    const context = { _enableRecorder: vi.fn(async () => {}) };

    expect(hasCodegenApi(context)).toBe(true);
    await startCodegen(context, sink);

    expect(context._enableRecorder).toHaveBeenCalledWith(
      { mode: 'recording', language: 'playwright-test', recorderMode: 'api' }, sink);
  });

  it('reports when neither API is available', () => {
    expect(hasCodegenApi({})).toBe(false);
  });
});
