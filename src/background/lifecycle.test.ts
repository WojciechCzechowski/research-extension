import { describe, expect, it } from 'vitest';
import { RUN_SCHEMA_VERSION, type Run, type RunStatus } from '../shared/run';
import { type RunEvent, transition } from './lifecycle';

const base = {
  schemaVersion: RUN_SCHEMA_VERSION,
  id: 'r1',
  question: 'q',
  createdAt: 0,
  steps: [],
};
const runs: Record<RunStatus, Run> = {
  running: { ...base, status: 'running' },
  writing: { ...base, status: 'writing', language: 'en' },
  done: { ...base, status: 'done', language: 'en', report: 'The report' },
};
const events: Record<RunEvent['type'], RunEvent> = {
  finish: { type: 'finish', language: 'en' },
  reportComplete: { type: 'reportComplete', report: 'The report' },
};

describe('Run lifecycle', () => {
  it.each<[RunStatus, RunEvent['type'], RunStatus]>([
    ['running', 'finish', 'writing'],
    ['writing', 'reportComplete', 'done'],
  ])('%s --%s--> %s', (from, event, to) => {
    expect(transition(runs[from], events[event])).toEqual({
      accepted: true,
      run: runs[to],
    });
  });

  it.each<[RunStatus, RunEvent['type']]>([
    ['running', 'reportComplete'],
    ['writing', 'finish'],
    ['done', 'finish'],
    ['done', 'reportComplete'],
  ])('rejects %s --%s-->', (from, event) => {
    expect(transition(runs[from], events[event])).toMatchObject({
      accepted: false,
    });
  });
});
