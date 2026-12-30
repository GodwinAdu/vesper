/** Each person's chats and their messages. Every function takes the user, so nobody reaches another's */
import { ago, db, newId, now } from './db';
import type { ChatLine, Mood } from './vesper';

export interface Chat { id: string; title: string; updated_at: string }
export interface Message { id: string; role: 'user' | 'assistant'; text: string; mood: string; failed: number; created_at: string }

/** Earlier turns sent with a question */
const HISTORY = 20;
/** Answers one person gets in a day: free models have daily limits shared by everyone */
const answersADay = () => Number(process.env.VESPER_ANSWERS_A_DAY) || 150;
/** How long one answer may hold its chat */
const ANSWER_MS = 150_000;

export class ChatError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export const listChats = (userId: string) =>
  db.all<Chat>('SELECT id, title, updated_at FROM chats WHERE user_id = ? ORDER BY updated_at DESC LIMIT 100', userId);

export const getChat = (userId: string, chatId: string) =>
  db.get<Chat>('SELECT id, title, updated_at FROM chats WHERE id = ? AND user_id = ?', chatId, userId);

export async function getMessages(userId: string, chatId: string): Promise<Message[] | null> {
  if (!await getChat(userId, chatId)) return null;
  return db.all<Message>('SELECT id, role, text, mood, failed, created_at FROM messages WHERE chat_id = ? ORDER BY seq', chatId);
}

export async function deleteChat(userId: string, chatId: string): Promise<boolean> {
  return db.transaction(async tx => {
    if (!await tx.run('DELETE FROM chats WHERE id = ? AND user_id = ?', chatId, userId)) return false;
    await tx.run('DELETE FROM messages WHERE chat_id = ?', chatId);
    await tx.run('DELETE FROM drawings WHERE chat_id = ?', chatId);
    return true;
  });
}

/** A chat's title: the start of its first question */
export function titleOf(question: string): string {
  const line = question.replace(/\s+/g, ' ').trim();
  return line.length > 60 ? `${line.slice(0, 57).replace(/\s\S*$/, '')}…` : line;
}

/**
 * Starts an answer: keeps the question and holds the chat, so one answer at a time is written in it.
 * @returns the chat (new when chatId is absent) and the turns before the question
 */
export async function beginAnswer(userId: string, chatId: string | undefined, question: string, mood: Mood): Promise<{ chat: Chat; history: ChatLine[]; created: boolean }> {
  const today = await db.get<{ n: number | string }>('SELECT COUNT(*) AS n FROM answers WHERE user_id = ? AND created_at > ?', userId, ago(24 * 60));
  if (Number(today?.n) >= answersADay()) throw new ChatError("That's all the answers Vesper can give you today. Come back tomorrow.", 429);

  let chat = chatId ? await getChat(userId, chatId) : undefined;
  if (chatId && !chat) throw new ChatError('That chat is gone.', 404);
  const created = !chat;
  if (!chat) {
    const id = newId('c');
    await db.run('INSERT INTO chats (id, user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', id, userId, titleOf(question), now(), now());
    chat = (await getChat(userId, id))!;
  }
  const until = new Date(Date.now() + ANSWER_MS).toISOString();
  if (!await db.run('UPDATE chats SET answering_until = ? WHERE id = ? AND (answering_until IS NULL OR answering_until < ?)', until, chat.id, now())) {
    throw new ChatError('Vesper is still answering in this chat.', 409);
  }
  const earlier = await db.all<{ role: 'user' | 'assistant'; text: string }>(
    'SELECT role, text FROM messages WHERE chat_id = ? AND failed = 0 ORDER BY seq DESC LIMIT ?', chat.id, HISTORY);
  await db.run("INSERT INTO messages (id, chat_id, role, text, mood, created_at) VALUES (?, ?, 'user', ?, ?, ?)", newId('m'), chat.id, question, mood, now());
  await db.run('INSERT INTO answers (user_id, created_at) VALUES (?, ?)', userId, now());
  return { chat, history: earlier.reverse().map(m => ({ role: m.role, content: m.text })), created };
}

/** Keeps the answer (or what was written of it) and lets the chat take the next question */
export async function endAnswer(chatId: string, text: string, mood: Mood, failed: boolean): Promise<void> {
  if (text.trim()) await db.run("INSERT INTO messages (id, chat_id, role, text, mood, failed, created_at) VALUES (?, ?, 'assistant', ?, ?, ?, ?)", newId('m'), chatId, text, mood, failed ? 1 : 0, now());
  await db.run('UPDATE chats SET answering_until = NULL, updated_at = ? WHERE id = ?', now(), chatId);
}

/** Old counts: only the last day is read */
export const tidyCounts = () => Promise.all([
  db.run('DELETE FROM answers WHERE created_at < ?', ago(2 * 24 * 60)),
  db.run('DELETE FROM codes WHERE created_at < ?', ago(2 * 24 * 60)),
  db.run('DELETE FROM uses WHERE created_at < ?', ago(2 * 24 * 60)),
]);
