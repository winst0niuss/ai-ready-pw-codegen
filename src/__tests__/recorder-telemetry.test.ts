import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Recorder } from '../recorder';

// Браузер не нужен: подставные page/context отдают recorder'у только то, что он вызывает
function makeFakes() {
  const handlers: Record<string, (arg: unknown) => void> = {};
  let sink: Record<string, (page: unknown, data: unknown, code: string) => void> = {};

  const page = {
    on: (event: string, handler: (arg: unknown) => void) => { handlers[event] = handler; },
    url: () => 'http://app.test/',
    goto: async () => {},
    isClosed: () => true,
    waitForTimeout: async () => {},
    evaluate: async () => '<body></body>',
    locator: () => ({ ariaSnapshot: async () => '- document' }),
  };
  const context = {
    exposeBinding: async () => {},
    addInitScript: async () => {},
    _enableRecorder: async (_options: unknown, eventSink: typeof sink) => { sink = eventSink; },
  };

  const log = (text: string) => handlers.console({ type: () => 'log', text: () => text });
  const xhr = (url: string) => {
    const request = { resourceType: () => 'xhr', url: () => url, method: () => 'GET', postData: () => null };
    handlers.request(request);
    handlers.response({ request: () => request, status: () => 200, headers: () => ({}) });
  };

  return { page, context, log, xhr, emit: (event: string, data: unknown) => sink[event](page, data, '') };
}

let outputDir: string;

beforeEach(() => {
  outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'recorder-'));
  vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(outputDir, { recursive: true, force: true });
});

describe('Recorder: console и network при actionUpdated', () => {
  it('keeps telemetry from every version of the action without leaking it to the next one', async () => {
    const { page, context, log, xhr, emit } = makeFakes();
    const recorder = new Recorder(context as any, page as any, 'http://app.test/', {
      outputDir, screenshots: false, inspectorWindow: false, viewport: { width: 800, height: 600 },
    } as any);
    await recorder.start();

    // Событие телеметрии, затем действие; ждём, пока очередь его обработает
    const step = async (name: string, event: string, data: unknown) => {
      log(`log ${name}`);
      xhr(`http://app.test/${name}`);
      emit(event, data);
      await recorder['actionQueue'];
    };
    await step('s', 'actionAdded', { name: 'fill', selector: '#q', text: 's' });
    await step('sh', 'actionUpdated', { name: 'fill', selector: '#q', text: 'sh' });
    await step('sho', 'actionUpdated', { name: 'fill', selector: '#q', text: 'sho' });
    await step('click', 'actionAdded', { name: 'click', selector: '#go' });
    await recorder.finalize();

    const actions = fs.readFileSync(path.join(outputDir, 'actions.jsonl'), 'utf-8')
      .trim().split('\n').map((line) => JSON.parse(line));
    const summary = actions.map((action) => ({
      logs: action.consoleLogs.map((entry: { text: string }) => entry.text),
      urls: action.networkRequests.map((request: { url: string }) => request.url),
    }));

    expect(summary).toEqual([
      {
        logs: ['log s', 'log sh', 'log sho'],
        urls: ['http://app.test/s', 'http://app.test/sh', 'http://app.test/sho'],
      },
      { logs: ['log click'], urls: ['http://app.test/click'] },
    ]);
  });
});
