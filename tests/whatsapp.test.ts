import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listChats } from '../lib/chats';
import { db } from '../lib/db';
import { userForPhone } from '../lib/users';
import { handleEvent, pieces, whatsappText } from '../lib/whatsapp';
import { instructions } from '../lib/vesper';

describe('whatsappText', () => {
  it("uses WhatsApp's marks and lists the sources as links", () => {
    expect(whatsappText('## Cocoa\nPrices are **up** [1], see [this](https://e.example/x).\n- one\n\n**Sources**\n1. [Board](https://cocobod.example/p)'))
      .toBe('*Cocoa*\nPrices are *up* [1], see this (https://e.example/x).\n• one\n\n*Sources*\n1. https://cocobod.example/p');
  });

  it('splits a long answer between paragraphs, under 4096 characters', () => {
    const para = 'word '.repeat(500).trim();
    const out = pieces([para, para, para].join('\n\n'));
    expect(out.length).toBe(3);
    for (const p of out) expect(p.length).toBeLessThanOrEqual(4096);
    expect(pieces('x '.repeat(5000)).every(p => p.length <= 4096)).toBe(true);
  });
});

let sent: Array<{ to: string; text: string }>;
let next = 1;
const incoming = (text: string | null, from = '+233241234567') => ({ id: `evt_${next++}`, type: 'whatsapp.message', message: { from, type: 'text', text, direction: 'incoming' } });

beforeEach(async () => {
  for (const table of ['users', 'chats', 'messages', 'answers', 'whatsapp_chats', 'events_seen']) await db.run(`DELETE FROM ${table}`);
  sent = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).includes('/agents/vesper/stream')) {
      expect(JSON.parse(init!.body as string).context.channel).toBe('whatsapp');
      const answer = 'Sunny **today** [1].\n\n**Sources**\n1. [Met](https://meteo.example/a)';
      return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: answer } }] })}\n\ndata: [DONE]\n`);
    }
    if (String(url).endsWith('/whatsapp')) { sent.push(JSON.parse(init!.body as string)); return Response.json({ id: 'w1', status: 'accepted' }, { status: 201 }); }
    throw new Error(`unexpected fetch ${url}`);
  }));
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('handleEvent', () => {
  it('answers by number, in a chat the web shows, and goes on in it until "new"', async () => {
    await handleEvent(incoming('Weather in Accra?'));
    expect(sent).toEqual([{ to: '+233241234567', text: 'Sunny *today* [1].\n\n*Sources*\n1. https://meteo.example/a' }]);
    const user = await userForPhone('+233241234567');
    expect(await listChats(user.id)).toHaveLength(1);
    await handleEvent(incoming('And tomorrow?'));
    expect(await listChats(user.id)).toHaveLength(1);
    await handleEvent(incoming('new'));
    await handleEvent(incoming('Something else'));
    expect(await listChats(user.id)).toHaveLength(2);
  });

  it('answers an event once, and says what it can read', async () => {
    const event = incoming('Hi');
    await handleEvent(event);
    await handleEvent(event);
    expect(sent).toHaveLength(1);
    await handleEvent(incoming(null));
    expect(sent.at(-1)!.text).toMatch(/only read words/);
    await handleEvent({ id: 'evt_s', type: 'whatsapp.status', message: { direction: 'outgoing' } });
    expect(sent).toHaveLength(2);
  });

  it('changes the mood, and points drawing elsewhere', async () => {
    await handleEvent(incoming('mood straight'));
    expect((await userForPhone('+233241234567')).mood).toBe('straight');
    await handleEvent(incoming('/draw a cat'));
    expect(sent.at(-1)!.text).toMatch(/can't send pictures on WhatsApp/);
  });
});

it('tells the agent it is on WhatsApp', () => {
  expect(instructions({ mood: 'fun', memories: '', now: new Date(), channel: 'whatsapp' })).toMatch(/on WhatsApp/);
});
