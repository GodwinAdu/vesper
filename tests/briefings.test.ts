import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { briefingQuestion, claimDue, getBriefing, makeBriefing, runDue, saveBriefing, topicsOf } from '../lib/briefings';
import { listChats } from '../lib/chats';
import { db } from '../lib/db';
import { userForPhone } from '../lib/users';

const at = (iso: string) => new Date(iso);

beforeEach(async () => {
  for (const table of ['users', 'chats', 'messages', 'answers', 'uses', 'briefings', 'telegram_links']) await db.run(`DELETE FROM ${table}`);
});

describe('topicsOf', () => {
  it('takes one a line (or ;), trimmed, without repeats, five at most', () => {
    expect(topicsOf(' cocoa prices \n\nBlack Stars; cocoa prices\na\nb\nc\nd')).toEqual(['cocoa prices', 'Black Stars', 'a', 'b', 'c']);
  });
});

describe('when briefings are due', () => {
  it('starts tomorrow when its hour has passed today, and today when it has not', async () => {
    await saveBriefing('u1', { topics: ['cocoa'], hour: 7, channel: 'web', active: true }, at('2026-12-30T09:30:00Z'));
    await saveBriefing('u2', { topics: ['cocoa'], hour: 11, channel: 'web', active: true }, at('2026-12-30T09:30:00Z'));
    expect(await claimDue(at('2026-12-30T10:00:00Z'))).toEqual([]);
    expect(await claimDue(at('2026-12-30T11:00:00Z'))).toEqual(['u2']);
    expect(await claimDue(at('2026-12-31T07:00:00Z'))).toEqual(['u1']);
  });

  it('claims each once a day, catches up on a missed hour, and skips ones turned off', async () => {
    const saved = at('2026-12-30T05:00:00Z');
    await saveBriefing('u1', { topics: ['cocoa'], hour: 6, channel: 'web', active: true }, saved);
    await saveBriefing('u2', { topics: ['cocoa'], hour: 6, channel: 'web', active: false }, saved);
    // The 06:00 run was missed: 08:00 makes it
    expect(await claimDue(at('2026-12-30T08:00:00Z'))).toEqual(['u1']);
    expect(await claimDue(at('2026-12-30T09:00:00Z'))).toEqual([]);
    expect(await claimDue(at('2026-12-31T06:00:00Z'))).toEqual(['u1']);
  });

  it("saving again on a day it was sent doesn't send it again", async () => {
    await saveBriefing('u1', { topics: ['cocoa'], hour: 6, channel: 'web', active: true }, at('2026-12-30T05:00:00Z'));
    expect(await claimDue(at('2026-12-30T06:00:00Z'))).toEqual(['u1']);
    await saveBriefing('u1', { topics: ['cocoa', 'gold'], hour: 9, channel: 'web', active: true }, at('2026-12-30T07:00:00Z'));
    expect(await claimDue(at('2026-12-30T09:00:00Z'))).toEqual([]);
    expect((await getBriefing('u1'))!.topics).toEqual(['cocoa', 'gold']);
  });
});

describe('making a briefing', () => {
  let telegram: any[];
  let sms: any[];
  beforeEach(() => {
    telegram = [];
    sms = [];
    process.env.TELEGRAM_BOT_TOKEN = '123:test';
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes('/agents/vesper/stream')) {
        const body = JSON.parse(init!.body as string);
        expect(body.input).toMatch(/My briefing for .*: cocoa; Black Stars/);
        const answer = 'Cocoa is up [1]. The Black Stars won.\n\n**Sources**\n1. [Board](https://cocobod.example/p)';
        return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: answer } }] })}\n\ndata: [DONE]\n`);
      }
      if (String(url).includes('api.telegram.org')) { telegram.push(JSON.parse(init!.body as string)); return Response.json({ ok: true, result: {} }); }
      if (String(url).endsWith('/sms')) { sms.push(JSON.parse(init!.body as string)); return Response.json({ id: 's' }, { status: 201 }); }
      throw new Error(`unexpected fetch ${url}`);
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); delete process.env.TELEGRAM_BOT_TOKEN; });

  it('keeps it as a chat and sends it on Telegram when linked', async () => {
    const user = await userForPhone('+233241234567');
    await db.run("INSERT INTO telegram_links (telegram_id, user_id, chat_id, created_at) VALUES ('42', ?, NULL, '2026-12-30')", user.id);
    await saveBriefing(user.id, { topics: ['cocoa', 'Black Stars'], hour: 7, channel: 'telegram', active: true });
    expect(await makeBriefing(user.id)).toBe('sent');
    expect(telegram).toHaveLength(1);
    expect(telegram[0].chat_id).toBe(42);
    expect(telegram[0].text).toMatch(/^☀️ <b>Your briefing<\/b>\n\nCocoa is up <a href="https:\/\/cocobod.example\/p">\[1\]<\/a>/);
    expect((await listChats(user.id))[0].title).toMatch(/My briefing/);
  });

  it('stays in the chats when Telegram is not linked', async () => {
    const user = await userForPhone('+233241234567');
    await saveBriefing(user.id, { topics: ['cocoa', 'Black Stars'], hour: 7, channel: 'telegram', active: true });
    expect(await makeBriefing(user.id)).toBe('kept');
    expect(telegram).toHaveLength(0);
  });

  it('texts a short version, a few a day', async () => {
    const user = await userForPhone('+233241234567');
    await saveBriefing(user.id, { topics: ['cocoa', 'Black Stars'], hour: 7, channel: 'sms', active: true });
    expect(await makeBriefing(user.id)).toBe('sent');
    expect(sms).toEqual([{ to: '+233241234567', text: 'Cocoa is up. The Black Stars won. (cocobod.example)' }]);
    expect(await makeBriefing(user.id)).toBe('sent');
    expect(await makeBriefing(user.id)).toBe('kept');
    expect(sms).toHaveLength(2);
  });

  it('tries a briefing that got no answer again at the next two runs, leaving no empty chat', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('data: {"error":"busy"}\n\ndata: [DONE]\n')));
    const user = await userForPhone('+233241234567');
    await saveBriefing(user.id, { topics: ['cocoa'], hour: 6, channel: 'web', active: true }, at('2026-12-30T05:00:00Z'));
    for (const hour of ['06', '07', '08']) {
      expect(await claimDue(at(`2026-12-30T${hour}:00:00Z`))).toEqual([user.id]);
      expect(await makeBriefing(user.id, at(`2026-12-30T${hour}:00:00Z`))).toBe('failed');
    }
    expect(await claimDue(at('2026-12-30T09:00:00Z'))).toEqual([]);
    expect(await listChats(user.id)).toHaveLength(0);
    // The next day starts again
    expect(await claimDue(at('2026-12-31T06:00:00Z'))).toEqual([user.id]);
    expect(await makeBriefing(user.id)).toBe('failed');
    expect(await claimDue(at('2026-12-31T07:00:00Z'))).toEqual([user.id]);
  });

  it('runs what is due, after answering', async () => {
    const user = await userForPhone('+233241234567');
    await saveBriefing(user.id, { topics: ['cocoa', 'Black Stars'], hour: 0, channel: 'web', active: true }, at('2026-12-29T12:00:00Z'));
    const run = await runDue(at('2026-12-30T00:00:00Z'));
    expect(run.claimed).toBe(1);
    expect(await listChats(user.id)).toHaveLength(0);
    await run.make();
    expect(await listChats(user.id)).toHaveLength(1);
    expect((await runDue(at('2026-12-30T01:00:00Z'))).claimed).toBe(0);
  });
});

it('asks for what is new on each topic', () => {
  expect(briefingQuestion(['cocoa', 'gold'], at('2026-12-30T07:00:00Z'))).toMatch(/^☀️ My briefing for Wednesday 30 December: cocoa; gold\. For each/);
});
