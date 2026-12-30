import { describe, expect, it } from 'vitest';
import { planOf, research } from '../lib/research';

const q = { question: 'Compare mobile money fees', history: [], mood: 'straight' as const, memories: '', now: new Date('2026-12-30T09:00:00Z') };

describe('research', () => {
  it('reads the plan as JSON, or one question a line, and falls back to the question', () => {
    expect(planOf('Here you go: ["MTN MoMo fees", "Telecel Cash fees"]', 'x')).toEqual(['MTN MoMo fees', 'Telecel Cash fees']);
    expect(planOf('1. MTN MoMo fees\n2. Telecel Cash fees\n- MTN MoMo fees', 'x')).toEqual(['MTN MoMo fees', 'Telecel Cash fees']);
    expect(planOf('["a","b","c","d","e","f"]'.replace(/"(\w)"/g, '"search $1"'), 'x')).toHaveLength(4);
    expect(planOf('', 'The question')).toEqual(['The question']);
  });

  it('searches each part, reads pages from different sites once, and cites them under the report', async () => {
    const replies = ['["MTN fees", "Telecel fees"]', 'MTN charges 1% [1]. Telecel is free [4].'];
    const asked: any[] = [];
    const said: string[] = [];
    const statuses: string[] = [];
    const used: Array<[string, any]> = [];
    const report = await research(q, {
      model: async request => {
        asked.push(request);
        const content = replies.shift()!;
        request.onText?.(content);
        return { content, usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 } };
      },
      useTool: async (name, params) => {
        used.push([name, params]);
        if (name === 'web-search') {
          return params.query === 'MTN fees'
            ? { results: [
                { title: 'MTN tariffs', url: 'https://mtn.example/fees', snippet: '1%' },
                { title: 'MTN again', url: 'https://mtn.example/other', snippet: 'same site' },
                { title: 'News', url: 'https://news.example/momo', snippet: 'fees' },
              ] }
            : { results: [
                { title: 'MTN tariffs', url: 'https://mtn.example/fees', snippet: 'already read' },
                { title: 'Telecel', url: 'https://telecel.example/cash', snippet: 'free' },
              ] };
        }
        return { title: `Page ${params.url}`, text: 'Page text' };
      },
      status: text => statuses.push(text),
      emit: text => said.push(text),
    });
    const reads = used.filter(([name]) => name === 'web-read').map(([, p]) => p.url);
    expect(reads).toEqual(['https://mtn.example/fees', 'https://news.example/momo', 'https://telecel.example/cash']);
    expect(statuses).toContain('Writing the report');
    expect(asked[1].messages[1].content).toContain('## Telecel fees');
    expect(report).toContain('**Sources**\n1. [MTN tariffs](https://mtn.example/fees)\n4. [Telecel](https://telecel.example/cash)');
    expect(said.join('')).toBe(report);
  });
});
