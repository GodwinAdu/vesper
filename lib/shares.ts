/**
 * Chats shared by link: anyone with the link reads the chat as it was when it was shared, without
 * signing in. Sharing again brings the same link up to date; stopping, or deleting the chat, ends it.
 */
import { randomBytes } from 'node:crypto';
import { getChat } from './chats';
import { db, now } from './db';

export const SHARE_TOKEN = /^[A-Za-z0-9_-]{22}$/;
export const sharePath = (token: string) => `/s/${token}`;

export interface SharedMessage { id: string; role: 'user' | 'assistant'; text: string; picture: string | null; kind: string }
export interface SharedChat { title: string; sharedAt: string; messages: SharedMessage[] }

/** The link's token for this chat, if it's shared */
export async function shareOf(userId: string, chatId: string): Promise<string | null> {
  return (await db.get<{ token: string }>('SELECT token FROM shares WHERE chat_id = ? AND user_id = ?', chatId, userId))?.token ?? null;
}

/**
 * Shares the chat as it is now, or brings its link up to date.
 * @returns the token, or null when it isn't this person's chat
 */
export async function shareChat(userId: string, chatId: string): Promise<string | null> {
  if (!await getChat(userId, chatId)) return null;
  const last = await db.get<{ seq: number | string | null }>('SELECT MAX(seq) AS seq FROM messages WHERE chat_id = ?', chatId);
  const upto = Number(last?.seq ?? 0);
  const token = randomBytes(16).toString('base64url');
  await db.run(
    'INSERT INTO shares (token, chat_id, user_id, upto_seq, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (chat_id) DO UPDATE SET upto_seq = excluded.upto_seq, updated_at = excluded.updated_at',
    token, chatId, userId, upto, now(), now());
  return shareOf(userId, chatId);
}

export async function stopSharing(userId: string, chatId: string): Promise<boolean> {
  return await db.run('DELETE FROM shares WHERE chat_id = ? AND user_id = ?', chatId, userId) > 0;
}

/** A shared chat as anyone with the link sees it: the messages up to when it was shared, answers that finished */
export async function sharedChat(token: string): Promise<SharedChat | null> {
  if (!SHARE_TOKEN.test(token)) return null;
  const share = await db.get<{ chat_id: string; upto_seq: number | string; updated_at: string; title: string }>(
    'SELECT s.chat_id, s.upto_seq, s.updated_at, c.title FROM shares s JOIN chats c ON c.id = s.chat_id WHERE s.token = ?', token);
  if (!share) return null;
  const messages = await db.all<SharedMessage>(
    'SELECT id, role, text, picture, kind FROM messages WHERE chat_id = ? AND seq <= ? AND failed = 0 ORDER BY seq', share.chat_id, Number(share.upto_seq));
  return { title: share.title, sharedAt: share.updated_at, messages };
}

/** True when this drawing is in a chat shared with this token, so the link's readers can see it */
export async function drawingShared(token: string, drawingId: string): Promise<boolean> {
  if (!SHARE_TOKEN.test(token)) return false;
  return Boolean(await db.get('SELECT 1 AS ok FROM shares s JOIN drawings d ON d.chat_id = s.chat_id WHERE s.token = ? AND d.id = ?', token, drawingId));
}
