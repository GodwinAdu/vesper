import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../lib/db';
import { getMessages, listChats } from '../lib/chats';
import { telegramMessages } from '../lib/telegram/format';
import { handleUpdate } from '../lib/telegram/handle';
import { linkOf } from '../lib/telegram/links';
import { instructions } from '../lib/vesper';

describe('telegramMessages', () => {
  it('turns Markdown into Telegram HTML, citations into links, and escapes the rest', () => {
    const [html] = telegramMessages([
      '## Cocoa',
      'Prices are **up** <a lot> & more [1], see [this](https://e.example/x).',
      '- one',
      '```js',
      'if (a < b) console.log("x")',
      '```',
      '**Sources**',
      '1. [Board](https://cocobod.example/p)',
    ].join('\n'));
    expect(html).toContain('<b>Cocoa</b>');
    expect(html).toContain('Prices are <b>up</b> &lt;a lot&gt; &amp; more <a href="https://cocobod.example/p">[1]</a>');
    expect(html).toContain('<a href="https://e.example/x">this</a>');
    expect(html).toContain('• one');
    expect(html).toContain('<pre>if (a &lt; b) console.log("x")</pre>');
  });

  it("doesn't link a javascript: address", () => {
    expect(telegramMessages('[x](javascript:alert(1))')[0]).not.toContain('<a');
  });

  it('splits a long answer into messages Telegram takes, and leaves drawings out', () => {
    const para = 'Word '.repeat(300).trim();
    const messages = telegramMessages([para, para, para, para, '![a cat](/api/drawings/d_0123456789abcdef0123456789abcdef)'].join('\n\n'));
    expect(messages.length).toBeGreaterThan(1);
    for (const m of messages) expect(m.length).toBeLessThanOrEqual(4096);
    expect(messages.join('')).not.toContain('api/drawings');
  });
});

// Telegram and the agent server, faked: what Vesper sent to Telegram is kept in `sent`
let sent: Array<{ method: string; body: any }>;
let answer: string;
beforeEach(async () => {
  for (const table of ['users', 'chats', 'messages', 'answers', 'uses', 'drawings', 'telegram_links', 'telegram_updates']) await db.run(`DELETE FROM ${table}`);
  process.env.TELEGRAM_BOT_TOKEN = '123:test-token';
  sent = [];
  answer = 'Sunny in Accra [1].\n\n**Sources**\n1. [Weather](https://w.example/a)';
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const telegram = String(url).match(/api\.telegram\.org\/bot[^/]+\/(\w+)/);
    if (telegram) {
      sent.push({ method: telegram[1], body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body });
      return Response.json({ ok: true, result: {} });
    }
    if (String(url).includes('/agents/vesper/stream')) {
      expect(JSON.parse(init!.body as string).context.channel).toBe('telegram');
      const events = [`data: ${JSON.stringify({ choices: [{ delta: { content: answer } }] })}`, 'data: [DONE]', ''].join('\n');
      return new Response(events, { headers: { 'content-type': 'text/event-stream' } });
    }
    throw new Error(`unexpected fetch ${url}`);
  }));
});
afterEach(() => { vi.unstubAllGlobals(); delete process.env.TELEGRAM_BOT_TOKEN; });

let nextUpdate = 1;
const message = (fields: Record<string, unknown>, from = 42) => ({
  update_id: nextUpdate++,
  message: { message_id: 1, chat: { id: from, type: 'private' }, from: { id: from }, ...fields },
});
const texts = () => sent.filter(s => s.method === 'sendMessage').map(s => s.body.text as string);

describe('handleUpdate', () => {
  it('asks someone new for their number, and links only their own', async () => {
    await handleUpdate(message({ text: 'hello' }));
    expect(texts().at(-1)).toMatch(/Share your phone number/);
    expect(sent.at(-1)!.body.reply_markup.keyboard[0][0].request_contact).toBe(true);

    await handleUpdate(message({ contact: { phone_number: '233241234567', user_id: 99 } }));
    expect(texts().at(-1)).toMatch(/your own number/);
    expect(await linkOf(42)).toBeNull();

    await handleUpdate(message({ contact: { phone_number: '233241234567', user_id: 42 } }));
    expect(texts().at(-1)).toMatch(/You're in/);
    expect((await linkOf(42))?.user.phone).toBe('+233241234567');
  });

  it('answers in a chat the web shows too, with the sources linked', async () => {
    await handleUpdate(message({ contact: { phone_number: '+233241234567', user_id: 42 } }));
    await handleUpdate(message({ text: 'Weather in Accra?' }));
    expect(texts().at(-1)).toBe('Sunny in Accra <a href="https://w.example/a">[1]</a>.\n\n<b>Sources</b>\n1. <a href="https://w.example/a">Weather</a>');
    const link = (await linkOf(42))!;
    const chats = await listChats(link.user.id);
    expect(chats).toHaveLength(1);
    expect(link.chatId).toBe(chats[0].id);
    const messages = await getMessages(link.user.id, chats[0].id);
    expect(messages!.map(m => m.role)).toEqual(['user', 'assistant']);

    // The next question goes on in the same chat; /new starts another
    await handleUpdate(message({ text: 'And tomorrow?' }));
    expect(await listChats(link.user.id)).toHaveLength(1);
    await handleUpdate(message({ text: '/new' }));
    await handleUpdate(message({ text: 'Something else' }));
    expect(await listChats(link.user.id)).toHaveLength(2);
  });

  it('handles an update Telegram sends twice only once', async () => {
    await handleUpdate(message({ contact: { phone_number: '+233241234567', user_id: 42 } }));
    const update = message({ text: 'Weather?' });
    await handleUpdate(update);
    await handleUpdate(update);
    expect(texts().filter(t => t.startsWith('Sunny'))).toHaveLength(1);
  });

  it('ignores groups, and changes the mood', async () => {
    await handleUpdate({ update_id: nextUpdate++, message: { message_id: 1, chat: { id: -5, type: 'group' }, from: { id: 42 }, text: 'hi' } });
    expect(sent).toHaveLength(0);
    await handleUpdate(message({ contact: { phone_number: '+233241234567', user_id: 42 } }));
    await handleUpdate(message({ text: '/mood straight' }));
    expect((await linkOf(42))?.user.mood).toBe('straight');
  });
});

describe('instructions on Telegram', () => {
  it("don't send people to a Run button Telegram doesn't have", () => {
    const at = { mood: 'fun' as const, memories: '', now: new Date() };
    expect(instructions({ ...at, channel: 'telegram' })).toMatch(/on Telegram/);
    expect(instructions({ ...at, channel: 'telegram' })).not.toMatch(/press Run/);
    expect(instructions(at)).toMatch(/press Run/);
  });
});
