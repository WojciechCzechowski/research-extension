import { describe, expect, it } from 'vitest';
import { actionTools, parseAction } from './contract';

describe('Action contract', () => {
  it('accepts a valid tool call as an Action', () => {
    const result = parseAction('search', { query: 'tidal energy', notes: '' });

    expect(result.data).toEqual({
      name: 'search',
      query: 'tidal energy',
      notes: '',
    });
  });

  it.each<[string, string, object]>([
    ['missing notes', 'search', { query: 'tidal energy' }],
    ['an invalid URL', 'open_page', { url: 'not a url', notes: '' }],
    ['an unknown argument', 'finish', { notes: '', language: 'en', extra: 1 }],
    ['an unknown Action', 'click', { notes: '' }],
  ])('rejects a tool call with %s', (_, name, args) => {
    expect(parseAction(name, args).success).toBe(false);
  });

  it('describes every Action as a tool whose JSON Schema requires notes', () => {
    expect(actionTools.map((tool) => tool.name)).toEqual(['search', 'open_page', 'finish']);
    for (const tool of actionTools) {
      expect(tool.input_schema).toMatchObject({
        type: 'object',
        additionalProperties: false,
        required: expect.arrayContaining(['notes']),
      });
    }
  });
});
