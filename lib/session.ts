/** Who is signed in: a cookie with their user id and an end date, signed with SESSION_SECRET */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { db, newId, now } from './db';
import { isMood, type Mood } from './vesper';

const COOKIE = 'vesper_session';
const DAYS = 60;

export interface User { id: string; phone: string; name: string; mood: Mood }

function secret(): string {
  const value = process.env.SESSION_SECRET ?? '';
  if (value.length >= 32) return value;
  if (process.env.NODE_ENV !== 'production') return 'vesper-while-developing-only-not-secret';
  throw new Error('Set SESSION_SECRET: 32 random characters or more');
}
const sign = (text: string) => createHmac('sha256', secret()).update(text).digest('hex');
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** The value of a session cookie for a user, good for DAYS */
export function sessionValue(userId: string, at = Date.now()): string {
  const body = `${userId}.${at + DAYS * 86_400_000}`;
  return `${body}.${sign(body)}`;
}

/** The user id in a session cookie that's signed and not expired */
export function readSession(value: string | undefined, at = Date.now()): string | null {
  const [id, until, signature] = (value ?? '').split('.');
  if (!id || !until || !signature || Number(until) < at) return null;
  return same(signature, sign(`${id}.${until}`)) ? id : null;
}

/** The person signed in, or null */
export async function currentUser(): Promise<User | null> {
  const id = readSession((await cookies()).get(COOKIE)?.value);
  if (!id) return null;
  const user = await db.get<User>('SELECT id, phone, name, mood FROM users WHERE id = ?', id);
  return user ? { ...user, mood: isMood(user.mood) ? user.mood : 'fun' } : null;
}

/** At the start of every page and action that needs someone: a layout alone doesn't guard them */
export async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) redirect('/login');
  return user;
}

/** Signs in the person with this number, making their account the first time */
export async function startSession(phone: string): Promise<void> {
  await db.run('INSERT INTO users (id, phone, created_at, seen_at) VALUES (?, ?, ?, ?) ON CONFLICT (phone) DO UPDATE SET seen_at = excluded.seen_at', newId('u'), phone, now(), now());
  const user = await db.get<{ id: string }>('SELECT id FROM users WHERE phone = ?', phone);
  (await cookies()).set(COOKIE, sessionValue(user!.id), {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: DAYS * 86_400,
  });
}

export const endSession = async () => { (await cookies()).delete(COOKIE); };
