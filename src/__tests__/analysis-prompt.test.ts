import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';

vi.mock('fs');

import { writeAnalysisPrompt } from '../utils/analysis-prompt';

const metadata = {
  startUrl: 'https://example.com',
  startedAt: '2026-04-16T10:00:00Z',
  endedAt: '2026-04-16T10:05:00Z',
  totalActions: 7,
  browserType: 'chromium',
  viewportSize: { width: 1280, height: 720 },
  viewportFixed: true,
};

describe('writeAnalysisPrompt', () => {
  beforeEach(() => vi.clearAllMocks());

  it('writes to SESSION.md in the output dir', () => {
    writeAnalysisPrompt('/tmp/recording', metadata);
    expect(fs.writeFileSync).toHaveBeenCalledWith(
      path.join('/tmp/recording', 'SESSION.md'),
      expect.any(String),
      'utf-8',
    );
  });

  it('includes the start URL', () => {
    writeAnalysisPrompt('/tmp/recording', metadata);
    const content = (fs.writeFileSync as any).mock.calls[0][1] as string;
    expect(content).toContain('https://example.com');
  });

  it('includes the action count', () => {
    writeAnalysisPrompt('/tmp/recording', metadata);
    const content = (fs.writeFileSync as any).mock.calls[0][1] as string;
    expect(content).toContain('7');
  });

  it('includes viewport dimensions', () => {
    writeAnalysisPrompt('/tmp/recording', metadata);
    const content = (fs.writeFileSync as any).mock.calls[0][1] as string;
    expect(content).toContain('1280x720 (fixed)');
  });

  it('marks a window-sized viewport as not fixed', () => {
    writeAnalysisPrompt('/tmp/recording', { ...metadata, viewportSize: { width: 1453, height: 780 }, viewportFixed: false });
    const content = (fs.writeFileSync as any).mock.calls[0][1] as string;
    expect(content).toContain('1453x780 (browser window size, not fixed');
  });

  it('handles a viewport that could not be measured', () => {
    writeAnalysisPrompt('/tmp/recording', { ...metadata, viewportSize: undefined, viewportFixed: false });
    const content = (fs.writeFileSync as any).mock.calls[0][1] as string;
    expect(content).toContain('**Viewport:** unknown');
  });

  it('puts the goal before the session info', () => {
    writeAnalysisPrompt('/tmp/recording', { ...metadata, goal: 'User can log in\nand sees the dashboard' });
    const content = (fs.writeFileSync as any).mock.calls[0][1] as string;
    expect(content).toContain('> User can log in\n> and sees the dashboard');
    expect(content.indexOf('User can log in')).toBeLessThan(content.indexOf('## Session Info'));
  });

  it('tells the AI to ask for the goal when it is not set', () => {
    writeAnalysisPrompt('/tmp/recording', metadata);
    const content = (fs.writeFileSync as any).mock.calls[0][1] as string;
    expect(content).toContain('Not specified');
    expect(content).toContain('ask the user');
  });

  it('gives the whole workflow: read, confirm, write, check', () => {
    writeAnalysisPrompt('/tmp/recording', metadata);
    const content = (fs.writeFileSync as any).mock.calls[0][1] as string;
    const order = ['Read the recording', 'Show the scenario', 'Write the test', 'Check it'].map((step) => content.indexOf(step));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(content).toContain('only source of truth');
  });

  it('includes browser type', () => {
    writeAnalysisPrompt('/tmp/recording', metadata);
    const content = (fs.writeFileSync as any).mock.calls[0][1] as string;
    expect(content).toContain('chromium');
  });
});
