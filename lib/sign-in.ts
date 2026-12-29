/**
 * Signing in with a code by SMS, through Kernova Messages (`/otp/send` and `/otp/check`: Kernova makes
 * the code, sends it and checks it). Codes cost message credit, so they're limited per number and per
 * day for everyone together.
 *
 * Without Kernova (developing on your own computer) the code is made here and shown on the page.
 */
import { randomInt } from 'node:crypto';
import { ago, db, now } from './db';
import { KernovaError, messages, messagesReady } from './kernova';

/** Codes one number can ask for: a few in 10 minutes, a few more in a day */
const PER_10_MINUTES = 3;
const PER_DAY = 8;
const smsADay = () => Number(process.env.VESPER_SMS_A_DAY) || 280;

export class SignInError extends Error {}

/**
 * A phone number as +<country><number>, or null. Numbers that start with 0 are taken as Ghanaian,
 * like 024 123 4567 → +233241234567.
 */
export function phoneNumber(input: string): string | null {
  let n = input.replace(/[\s().-]/g, '');
  if (n.startsWith('00')) n = `+${n.slice(2)}`;
  else if (/^0\d{9}$/.test(n)) n = `+233${n.slice(1)}`;
  else if (/^233\d{9}$/.test(n)) n = `+${n}`;
  return /^\+[1-9]\d{7,14}$/.test(n) ? n : null;
}

export const developing = () => !messagesReady() && process.env.NODE_ENV !== 'production';

// While developing: the codes made here, by number
const localCodes = globalThis as { __vesperCodes?: Map<string, { code: string; until: number; tries: number }> };
const local = () => (localCodes.__vesperCodes ??= new Map());

/** Sends a sign-in code. @returns the code itself only while developing, or with a preview's test key */
export async function sendCode(phone: string): Promise<{ shownCode?: string }> {
  if (!messagesReady() && !developing()) throw new SignInError("Sign-in by SMS isn't set up here yet.");
  const recent = await db.get<{ n: number | string }>('SELECT COUNT(*) AS n FROM codes WHERE phone = ? AND created_at > ?', phone, ago(10));
  const today = await db.get<{ n: number | string }>('SELECT COUNT(*) AS n FROM codes WHERE phone = ? AND created_at > ?', phone, ago(24 * 60));
  if (Number(recent?.n) >= PER_10_MINUTES || Number(today?.n) >= PER_DAY) throw new SignInError('Too many codes for this number. Wait a while, then try again.');
  const everyone = await db.get<{ n: number | string }>('SELECT COUNT(*) AS n FROM codes WHERE sent = 1 AND created_at > ?', ago(24 * 60));
  if (Number(everyone?.n) >= smsADay()) throw new SignInError('Vesper has sent all the sign-in codes it can today. Try again tomorrow.');

  if (developing()) {
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    local().set(phone, { code, until: Date.now() + 10 * 60_000, tries: 0 });
    await db.run('INSERT INTO codes (phone, sent, created_at) VALUES (?, 0, ?)', phone, now());
    return { shownCode: code };
  }
  try {
    const sent = await messages<{ test?: boolean; code?: string }>('/otp/send', { to: phone });
    await db.run('INSERT INTO codes (phone, sent, created_at) VALUES (?, ?, ?)', phone, sent.test ? 0 : 1, now());
    // A preview's key sends nothing and gives the code back, so a preview can be tried
    return sent.test && sent.code ? { shownCode: sent.code } : {};
  } catch (err) {
    if (err instanceof KernovaError && (err.code === 'invalid_number' || err.code === 'opted_out')) throw new SignInError(err.message);
    if (err instanceof KernovaError && err.code === 'no_credit') throw new SignInError("Vesper can't send codes right now. Try again later.");
    throw err;
  }
}

/** @returns null when the code is right, else why not */
export async function checkCode(phone: string, code: string): Promise<string | null> {
  if (!/^\d{4,8}$/.test(code)) return 'Type the code from the SMS: only its digits.';
  if (developing()) {
    const kept = local().get(phone);
    if (!kept || kept.until < Date.now()) return 'That code has expired. Ask for a new one.';
    if (++kept.tries > 5) {
      local().delete(phone);
      return 'Too many wrong codes. Ask for a new one.';
    }
    if (kept.code !== code) return 'That code is not right.';
    local().delete(phone);
    return null;
  }
  const check = await messages<{ valid: boolean; reason?: string; triesLeft?: number }>('/otp/check', { to: phone, code });
  if (check.valid) return null;
  if (check.reason === 'expired' || check.reason === 'no_code') return 'That code has expired. Ask for a new one.';
  if (check.reason === 'too_many_tries') return 'Too many wrong codes. Ask for a new one.';
  return check.triesLeft !== undefined ? `That code is not right. ${check.triesLeft} tries left.` : 'That code is not right.';
}
