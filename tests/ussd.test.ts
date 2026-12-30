import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listChats } from '../lib/chats';
import { db } from '../lib/db';
import { kernovaSent } from '../lib/kernova';
import { choose, MENU, MOST_SCREEN, smsText, stepOf, toGsm } from '../lib/ussd';
import { userForPhone } from '../lib/users';

describe('the menu', () => {
  it('fits every screen on a phone', () => {
    const screens = [stepOf(''), ...MENU.items!.map((it, i) => (it.items ? stepOf(String(i + 1)) : null)).filter(Boolean)] as Array<{ reply: string }>;
    expect(screens.length).toBe(4);
    for (const s of screens) {
      expect(s.reply.startsWith('CON ')).toBe(true);
      expect(s.reply.length).toBeLessThanOrEqual(MOST_SCREEN);
    }
  });

  it('goes into a menu, back with 0, and stays put on a wrong number', () => {
    expect(stepOf('').reply).toMatch(/^CON Vesper.*\n1\. Ghana news today/s);
    expect(stepOf('3').reply).toMatch(/^CON Money\n1\. Cedi/);
    expect(stepOf('3*0').reply).toBe(stepOf('').reply);
    expect(stepOf('9').reply).toMatch(/^CON Choose a number\.\nVesper/);
    expect(stepOf('3*7').reply).toMatch(/^CON Choose a number\.\nMoney/);
    expect(stepOf('1').ask?.label).toBe('Ghana news today');
    expect(stepOf('5*2').ask?.ask).toMatch(/Kumasi/);
    expect(stepOf('3*0*4*1').ask?.label).toBe('Black Stars');
  });
});

describe('smsText', () => {
  it('is plain GSM, at most two parts, with the first source at the end', () => {
    const text = smsText(`The cedi is at **GH₵15.20** to the dollar [1] – down a little…\n\n${'More words here. '.repeat(40)}\n\n**Sources**\n1. [Rates](https://www.bog.gov.gh/rates)\n2. [Other](https://o.example)`);
    expect(text.startsWith('The cedi is at GHS 15.20 to the dollar - down a little...')).toBe(true);
    expect(text.endsWith('(bog.gov.gh)')).toBe(true);
    expect(text.length).toBeLessThanOrEqual(306);
    expect(text).not.toMatch(/[*[\]₵–…]|https?:/);
  });

  it('drops what SMS can\'t carry plainly', () => {
    expect(toGsm('Akwaaba 🌍 “hi” ’tis')).toBe('Akwaaba "hi" \'tis');
    expect(toGsm('about\u00a0GH₵\u202f11.8 per\u00a0$1')).toBe('about GHS 11.8 per $1');
    expect(toGsm('1 GHS → USD ≈ 0.085, 31°C')).toBe('1 GHS -> USD ~ 0.085, 31C');
  });

  it("doesn't end on a list's next number", () => {
    const long = `1. ${'First story words. '.repeat(8)}2. ${'Second story words go here. '.repeat(3)}3. ${'Third. '.repeat(20)}`;
    expect(smsText(long)).not.toMatch(/\s\d\.$/);
  });
});

describe('kernovaSent', () => {
  const sign = (body: string, t: number) => `t=${t},v1=${createHmac('sha256', 'kn_app_test').update(`${t}.${body}`).digest('hex')}`;
  it('takes a step Kernova signed in the last 5 minutes, and nothing else', () => {
    const now = Date.now();
    const t = Math.floor(now / 1000);
    expect(kernovaSent('text=1', sign('text=1', t), now)).toBe(true);
    expect(kernovaSent('text=2', sign('text=1', t), now)).toBe(false);
    expect(kernovaSent('text=1', sign('text=1', t - 600), now)).toBe(false);
    expect(kernovaSent('text=1', null, now)).toBe(false);
  });
});

describe('choose', () => {
  let sms: Array<{ to: string; text: string }>;
  beforeEach(async () => {
    for (const table of ['users', 'chats', 'messages', 'answers', 'uses']) await db.run(`DELETE FROM ${table}`);
    delete process.env.VESPER_USSD_A_DAY;
    delete process.env.VESPER_USSD_SMS_A_DAY;
    sms = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes('/agents/vesper/stream')) {
        expect(JSON.parse(init!.body as string).context.channel).toBe('sms');
        const answer = 'Sunny, 31C [1].\n\n**Sources**\n1. [Met](https://meteo.gov.gh/accra)';
        return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: answer } }] })}\n\ndata: [DONE]\n`);
      }
      if (String(url).endsWith('/sms')) { sms.push(JSON.parse(init!.body as string)); return Response.json({ id: 's1', status: 'sent' }, { status: 201 }); }
      throw new Error(`unexpected fetch ${url}`);
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('ends the call at once, then texts the answer and keeps it as a chat', async () => {
    const chosen = await choose('+233241234567', stepOf('5*1').ask!);
    expect(chosen.reply).toMatch(/^END Vesper is finding out: Accra\./);
    expect(chosen.reply.length).toBeLessThanOrEqual(MOST_SCREEN);
    await chosen.send!();
    expect(sms).toEqual([{ to: '+233241234567', text: 'Sunny, 31C. (meteo.gov.gh)' }]);
    const user = await userForPhone('+233241234567');
    expect((await listChats(user.id))[0].title).toMatch(/weather in Accra/);
  });

  it('stops at a few a day for a number, and a few hundred for everyone', async () => {
    process.env.VESPER_USSD_A_DAY = '2';
    const item = stepOf('1').ask!;
    expect((await choose('+233241234567', item)).send).toBeTruthy();
    expect((await choose('+233241234567', item)).send).toBeTruthy();
    const third = await choose('+233241234567', item);
    expect(third.send).toBeUndefined();
    expect(third.reply).toMatch(/^END That's all/);

    process.env.VESPER_USSD_SMS_A_DAY = '3';
    expect((await choose('+233201111111', item)).send).toBeTruthy();
    expect((await choose('+233202222222', item)).reply).toMatch(/all the SMS answers it can today/);
  });
});
