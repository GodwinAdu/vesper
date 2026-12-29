import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../lib/db';
import { checkCode, phoneNumber, sendCode } from '../lib/sign-in';

describe('phone numbers', () => {
  it('takes Ghanaian numbers with 0 and international ones', () => {
    expect(phoneNumber('024 123 4567')).toBe('+233241234567');
    expect(phoneNumber('233241234567')).toBe('+233241234567');
    expect(phoneNumber('+44 (20) 7946-0958')).toBe('+442079460958');
    expect(phoneNumber('0044 20 7946 0958')).toBe('+442079460958');
    for (const bad of ['', '12', 'abc', '+0123456789', '024123']) expect(phoneNumber(bad)).toBeNull();
  });
});

describe('codes through Kernova Messages', () => {
  let calls: Array<{ url: string; body: any }>;
  let answers: Record<string, unknown>;
  beforeEach(async () => {
    calls = [];
    answers = { '/otp/send': { id: 'msg_1', status: 'sent', test: false }, '/otp/check': { valid: true } };
    await db.run('DELETE FROM codes');
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      const path = String(url).replace('https://kernova.test/messages', '');
      calls.push({ url: path, body: JSON.parse(String(init.body)) });
      const answer = answers[path] as Record<string, unknown> & { status?: number };
      return new Response(JSON.stringify(answer), { status: (answer as { httpStatus?: number }).httpStatus ?? 200 });
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); delete process.env.VESPER_SMS_A_DAY; });

  it('asks Kernova to send and check the code, with the app key', async () => {
    expect(await sendCode('+233241234567')).toEqual({});
    expect(await checkCode('+233241234567', '123456')).toBeNull();
    expect(calls).toEqual([{ url: '/otp/send', body: { to: '+233241234567' } }, { url: '/otp/check', body: { to: '+233241234567', code: '123456' } }]);
  });

  it("shows a preview's test code", async () => {
    answers['/otp/send'] = { id: 'm', status: 'sent', test: true, code: '424242' };
    expect(await sendCode('+233241234567')).toEqual({ shownCode: '424242' });
  });

  it('limits codes per number, and for everyone in a day', async () => {
    for (let i = 0; i < 3; i++) await sendCode('+233241234567');
    await expect(sendCode('+233241234567')).rejects.toThrow(/Too many codes/);
    process.env.VESPER_SMS_A_DAY = '4';
    await sendCode('+233201111111');
    await expect(sendCode('+233202222222')).rejects.toThrow(/all the sign-in codes/);
  });

  it('says why a code is wrong, and refuses one that is not digits without asking', async () => {
    answers['/otp/check'] = { valid: false, reason: 'wrong_code', triesLeft: 2 };
    expect(await checkCode('+233241234567', '000000')).toBe('That code is not right. 2 tries left.');
    expect(await checkCode('+233241234567', 'abc')).toMatch(/only its digits/);
    expect(calls).toHaveLength(1);
  });

  it('passes on a number Kernova refuses', async () => {
    answers['/otp/send'] = { error: 'That number has opted out', code: 'opted_out', httpStatus: 400 };
    await expect(sendCode('+233241234567')).rejects.toThrow('That number has opted out');
  });
});

describe('codes while developing, without Kernova', () => {
  const saved = { url: process.env.KERNOVA_MESSAGES_URL };
  beforeEach(async () => { delete process.env.KERNOVA_MESSAGES_URL; await db.run('DELETE FROM codes'); });
  afterEach(() => { process.env.KERNOVA_MESSAGES_URL = saved.url; });

  it('makes a code, shows it, and takes it once', async () => {
    const { shownCode } = await sendCode('+233241234567');
    expect(shownCode).toMatch(/^\d{6}$/);
    expect(await checkCode('+233241234567', shownCode === '000000' ? '111111' : '000000')).toBe('That code is not right.');
    expect(await checkCode('+233241234567', shownCode!)).toBeNull();
    expect(await checkCode('+233241234567', shownCode!)).toMatch(/expired/);
  });
});
