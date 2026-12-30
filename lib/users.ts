/** People by phone number: the same person on the web, on Telegram and on USSD */
import { db, newId, now } from './db';
import type { User } from './session';
import { isMood } from './vesper';

/** The person with this number (as +<country><number>), making their account the first time */
export async function userForPhone(phone: string): Promise<User> {
  await db.run('INSERT INTO users (id, phone, created_at, seen_at) VALUES (?, ?, ?, ?) ON CONFLICT (phone) DO UPDATE SET seen_at = excluded.seen_at', newId('u'), phone, now(), now());
  const user = (await db.get<{ id: string; phone: string; name: string; mood: string }>('SELECT id, phone, name, mood FROM users WHERE phone = ?', phone))!;
  return { id: user.id, phone: user.phone, name: user.name, mood: isMood(user.mood) ? user.mood : 'fun' };
}
