import { describe, expect, it } from 'vitest';
import type { ConsoleLogEntry } from '../types';
import { collapseConsoleLogs } from '../utils/console-logs';

const log = (text: string, timestamp: string, level: ConsoleLogEntry['level'] = 'error'): ConsoleLogEntry =>
  ({ level, text, timestamp });

describe('collapseConsoleLogs', () => {
  it('keeps one entry per repeated message, with a count and the first timestamp', () => {
    const logs = [log('boom', 't1'), log('ready', 't2', 'info'), log('boom', 't3'), log('boom', 't4')];

    expect(collapseConsoleLogs(logs)).toEqual([
      { level: 'error', text: 'boom', timestamp: 't1', count: 3 },
      { level: 'info', text: 'ready', timestamp: 't2' },
    ]);
  });

  it('does not merge the same text with different levels', () => {
    expect(collapseConsoleLogs([log('x', 't1', 'error'), log('x', 't2', 'warn')])).toHaveLength(2);
  });

  it('truncates long messages and says how long they were', () => {
    const [entry] = collapseConsoleLogs([log('a'.repeat(5000), 't1')]);

    expect(entry.text).toBe('a'.repeat(2000) + '… [truncated: 5000 chars]');
  });

  it('does not modify the input: an updated action is written again from the same logs', () => {
    const logs = [log('boom', 't1'), log('boom', 't2')];
    collapseConsoleLogs(logs);

    expect(collapseConsoleLogs(logs)[0].count).toBe(2);
    expect(logs[0]).not.toHaveProperty('count');
  });
});
