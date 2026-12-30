import { describe, expect, it } from 'vitest';
import { answer, instructions, sourcesBlock, type Abilities } from '../lib/vesper';

type Reply = { content: string; toolCalls?: Array<{ id: string; name: string; arguments: Record<string, unknown> }> };

/** A model that answers with the replies given, in turn, streaming each one's text */
function rig(replies: Reply[], tools: Record<string, (params: Record<string, unknown>) => unknown> = {}) {
  const seen: any[] = [];
  const said: string[] = [];
  const statuses: string[] = [];
  const remembered: string[] = [];
  const used: Array<[string, Record<string, unknown>]> = [];
  const can: Abilities = {
    model: async request => {
      seen.push(structuredClone({ ...request, onText: undefined }));
      const reply = replies.shift() ?? { content: '' };
      if (reply.content) request.onText?.(reply.content);
      return { ...reply, usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 } } as never;
    },
    useTool: async (name, params) => { used.push([name, params]); return tools[name]?.(params); },
    remember: async fact => { remembered.push(fact); },
    status: text => statuses.push(text),
    emit: text => said.push(text),
  };
  return { can, seen, said, statuses, remembered, used };
}
const q = (question: string, over = {}) => ({ question, history: [], mood: 'fun' as const, memories: '', now: new Date('2026-12-29T09:00:00Z'), ...over });

describe('answering', () => {
  it('answers from the model when no tool is needed, streaming it', async () => {
    const r = rig([{ content: 'Hello! What can I do for you?' }]);
    expect(await answer(q('hi'), r.can)).toBe('Hello! What can I do for you?');
    expect(r.said.join('')).toBe('Hello! What can I do for you?');
    expect(r.seen[0].messages.at(-1)).toEqual({ role: 'user', content: 'hi' });
    expect(r.seen[0].tools.map((t: { name: string }) => t.name)).toEqual(['web-search', 'web-read', 'calculate', 'remember']);
  });

  it('searches, numbers the results, and lists only the cited sources under the answer', async () => {
    const r = rig([
      { content: '', toolCalls: [{ id: 't1', name: 'web_search', arguments: { query: 'Ghana news today' } }] },
      { content: 'The cedi rose [2], and it rained in Accra [1].' },
    ], {
      'web-search': () => ({ query: 'x', results: [
        { title: 'Rain in Accra', url: 'https://news.example/rain', snippet: 'Wet' },
        { title: 'Cedi gains', url: 'https://money.example/cedi', snippet: 'Up' },
        { title: 'Not cited', url: 'https://other.example/', snippet: 'Unused' },
        { title: 'A trap', url: 'javascript:alert(1)', snippet: 'Bad' },
      ] }),
    });
    const text = await answer(q('news?'), r.can);
    expect(r.used).toEqual([['web-search', { query: 'Ghana news today', maxResults: 6 }]]);
    expect(r.statuses).toEqual(['Searching the web: Ghana news today']);
    const toolResult = r.seen[1].messages.at(-1);
    expect(toolResult).toMatchObject({ role: 'tool', toolCallId: 't1' });
    expect(toolResult.content).toContain('[1] Rain in Accra (news.example)');
    expect(toolResult.content).not.toContain('javascript:');
    expect(text).toBe('The cedi rose [2], and it rained in Accra [1].\n\n**Sources**\n1. [Rain in Accra](https://news.example/rain)\n2. [Cedi gains](https://money.example/cedi)');
    expect(r.said.join('')).toBe(text);
  });

  it('reads a page, keeps its number, and remembers a fact', async () => {
    const r = rig([
      { content: 'Let me look.', toolCalls: [{ id: 'a', name: 'web-read', arguments: { url: 'https://site.example/post' } }, { id: 'b', name: 'remember', arguments: { fact: 'Lives in Kumasi' } }] },
      { content: 'It says so [1].' },
    ], { 'web-read': () => ({ url: 'https://site.example/post', title: 'The post', text: 'Body text' }) });
    const text = await answer(q('read it'), r.can);
    expect(r.remembered).toEqual(['Lives in Kumasi']);
    expect(r.statuses).toEqual(['Reading site.example', 'Remembering that']);
    expect(text).toContain('Let me look.\n\nIt says so [1].');
    expect(text).toContain('1. [The post](https://site.example/post)');
  });

  it("tells the model when the search failed, and doesn't invent a source", async () => {
    const r = rig([
      { content: '', toolCalls: [{ id: 't', name: 'web_search', arguments: { query: 'x' } }] },
      { content: "I couldn't check the web just now [1]." },
    ], { 'web-search': () => ({ error: true, message: 'All services are paused' }) });
    const text = await answer(q('x'), r.can);
    expect(r.seen[1].messages.at(-1).content).toMatch(/didn't work: All services are paused/);
    expect(text).not.toContain('Sources');
  });

  it('gives the last step no tools, and fails on an empty answer', async () => {
    const loop = Array.from({ length: 6 }, (_, n) => ({ content: '', toolCalls: [{ id: `t${n}`, name: 'remember', arguments: { fact: 'x' } }] }));
    const r = rig(loop);
    await expect(answer(q('x'), r.can)).rejects.toThrow(/most steps/);
    expect(r.seen[5].tools).toBeUndefined();
    await expect(answer(q('x'), rig([{ content: '  ' }]).can)).rejects.toThrow(/empty/);
  });

  it('stops searching after three, and gives the last step what was found as plain text', async () => {
    const search = (n: number) => ({ content: '', toolCalls: [{ id: `s${n}`, name: 'web-search', arguments: { query: `q${n}` } }] });
    const r = rig([search(0), search(1), search(2), search(3), search(4), { content: 'Done [1].' }], {
      'web-search': p => ({ results: [{ title: `About ${p.query}`, url: `https://example.com/${p.query}`, snippet: 's' }] }),
    });
    expect(await answer(q('x'), r.can)).toContain('Done [1].');
    expect(r.used).toHaveLength(3);
    expect(r.seen[3].tools.map((t: { name: string }) => t.name)).toEqual(['web-read', 'calculate', 'remember']);
    expect(r.seen[4].messages.at(-1).content).toContain('No more searching');
    const last = r.seen[5];
    expect(last.tools).toBeUndefined();
    expect(last.messages.some((m: { role: string }) => m.role === 'tool' || m.role === 'assistant')).toBe(false);
    expect(last.messages.at(-1).content).toContain('[1] About q0 (example.com)');
  });

  it('tries the next model when a step fails before writing anything', async () => {
    const r = rig([{ content: 'Fine.' }]);
    const models: Array<string | undefined> = [];
    const model = r.can.model;
    r.can.fallbackModels = ['free:smart', 'free:fast'];
    r.can.model = async request => {
      models.push(request.model);
      if (models.length < 3) throw new Error('Parsing failed');
      return model(request);
    };
    expect(await answer(q('x'), r.can)).toBe('Fine.');
    expect(models).toEqual([undefined, 'free:smart', 'free:fast']);

    r.can.model = async () => { throw new Error('down'); };
    await expect(answer(q('x'), r.can)).rejects.toThrow('down');
  });

  it('works out sums with math-eval, and sends what a picture showed with the question', async () => {
    const r = rig([
      { content: '', toolCalls: [{ id: 't1', name: 'calculate', arguments: { expression: '2500 * 1.1' } }] },
      { content: 'GH₵2,750.' },
    ], { 'math-eval': p => ({ expression: p.expression, result: 2750 }) });
    expect(await answer(q('10% more on 2500?', { picture: 'A receipt for GH₵2,500' }), r.can)).toBe('GH₵2,750.');
    expect(r.used).toEqual([['math-eval', { expression: '2500 * 1.1' }]]);
    expect(r.seen[1].messages.at(-1).content).toBe('2500 * 1.1 = 2750');
    expect(r.seen[0].messages.at(-1).content).toContain('[They sent a picture with this. What it shows, as described by Vesper\'s eyes: A receipt for GH₵2,500]');
  });

  it("doesn't try again once part of the step was shown", async () => {
    const r = rig([]);
    let calls = 0;
    r.can.fallbackModels = ['free:smart'];
    r.can.model = async request => { calls++; request.onText?.('Half'); throw new Error('cut off'); };
    await expect(answer(q('x'), r.can)).rejects.toThrow('cut off');
    expect(calls).toBe(1);
  });

  it('sends the chat so far, the mood, the date and what it remembers', async () => {
    const r = rig([{ content: 'Sure.' }]);
    await answer(q('and now?', { mood: 'straight', memories: '- Lives in Kumasi', history: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }] }), r.can);
    const [system, ...rest] = r.seen[0].messages;
    expect(system.content).toContain('YOUR MOOD: STRAIGHT');
    expect(system.content).toContain('Tuesday, 29 December 2026 at 09:00 UTC');
    expect(system.content).toContain('- Lives in Kumasi');
    expect(rest.map((m: { content: string }) => m.content)).toEqual(['hi', 'hello', 'and now?']);
    expect(instructions({ mood: 'fun', memories: '', now: new Date() })).not.toContain('WHAT YOU REMEMBER');
  });
});

describe('the sources block', () => {
  it('counts 【n】 as a citation, as GPT-OSS writes them', async () => {
    const r = rig([
      { content: '', toolCalls: [{ id: 't1', name: 'web-search', arguments: { query: 'x' } }] },
      { content: 'Kane won it【1】.' },
    ], { 'web-search': () => ({ results: [{ title: 'Ballon', url: 'https://example.com/b', snippet: '' }] }) });
    expect(await answer(q('x'), r.can)).toContain('1. [Ballon](https://example.com/b)');
  });

  it('is empty with no sources, and strips brackets from titles', () => {
    expect(sourcesBlock([])).toBe('');
    expect(sourcesBlock([{ n: 3, title: 'A [b] c', url: 'https://x.example/' }])).toBe('\n\n**Sources**\n3. [A b c](https://x.example/)');
  });
});
