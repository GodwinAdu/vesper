/**
 * Who a Telegram account is in Vesper: the person with the phone number Telegram confirmed when they
 * shared their contact, so their chats and memory are the same on the web and on Telegram.
 */
import { db, newId, now } from '../db';
import { phoneNumber } from '../sign-in';
import type { User } from '../session';
import { isMood } from '../vesper';

export interface Link { user: User; chatId: string | null }

export async function linkOf(telegramId: number): Promise<Link | null> {
  const row = await db.get<{ id: string; phone: string; name: string; mood: string; chat_id: string | null }>(
    'SELECT u.id, u.phone, u.name, u.mood, l.chat_id FROM telegram_links l JOIN users u ON u.id = l.user_id WHERE l.telegram_id = ?', String(telegramId));
  if (!row) return null;
  return { user: { id: row.id, phone: row.phone, name: row.name, mood: isMood(row.mood) ? row.mood : 'fun' }, chatId: row.chat_id };
}

/**
 * Links an account to the person with this number, making their account the first time, as signing in
 * on the web does. Only for a contact Telegram says is the sender's own.
 * @returns null when the number isn't one Vesper takes
 */
export async function linkByPhone(telegramId: number, rawPhone: string): Promise<User | null> {
  const phone = phoneNumber(rawPhone.startsWith('+') ? rawPhone : `+${rawPhone}`);
  if (!phone) return null;
  await db.run('INSERT INTO users (id, phone, created_at, seen_at) VALUES (?, ?, ?, ?) ON CONFLICT (phone) DO UPDATE SET seen_at = excluded.seen_at', newId('u'), phone, now(), now());
  const user = await db.get<{ id: string; phone: string; name: string; mood: string }>('SELECT id, phone, name, mood FROM users WHERE phone = ?', phone);
  await db.run(
    'INSERT INTO telegram_links (telegram_id, user_id, chat_id, created_at) VALUES (?, ?, NULL, ?) ON CONFLICT (telegram_id) DO UPDATE SET user_id = excluded.user_id, chat_id = NULL',
    String(telegramId), user!.id, now());
  return { id: user!.id, phone: user!.phone, name: user!.name, mood: isMood(user!.mood) ? user!.mood : 'fun' };
}

export const unlink = (telegramId: number) => db.run('DELETE FROM telegram_links WHERE telegram_id = ?', String(telegramId));

/** The chat Telegram messages go on in (null: a new one with the next question) */
export const setChat = (telegramId: number, chatId: string | null) =>
  db.run('UPDATE telegram_links SET chat_id = ? WHERE telegram_id = ?', chatId, String(telegramId));

export const setMood = (userId: string, mood: 'fun' | 'straight') => db.run('UPDATE users SET mood = ? WHERE id = ?', mood, userId);

/** True the first time an update comes: Telegram sends one again when it doesn't hear back in time */
export async function firstTime(updateId: number): Promise<boolean> {
  return await db.run('INSERT INTO telegram_updates (update_id, created_at) VALUES (?, ?) ON CONFLICT (update_id) DO NOTHING', String(updateId), now()) > 0;
}
