/**
 * How much of each costly thing a person may use in a day: listening, speaking and drawing, on top
 * of the answers chats.ts counts. Drawings are kept with their chat and served only to their owner.
 */
import { ago, db, newId, now } from './db';

export type Use = 'listen' | 'speak' | 'draw';

const A_DAY: Record<Use, { env: string; standard: number; full: string }> = {
  listen: { env: 'VESPER_LISTENS_A_DAY', standard: 100, full: "That's all Vesper can listen to for you today. Type instead, or come back tomorrow." },
  speak: { env: 'VESPER_READS_A_DAY', standard: 100, full: "That's all Vesper can read aloud for you today. Come back tomorrow." },
  draw: { env: 'VESPER_DRAWINGS_A_DAY', standard: 10, full: "That's all the pictures Vesper can draw for you today. Come back tomorrow." },
};

export const usesADay = (use: Use) => Number(process.env[A_DAY[use].env]) || A_DAY[use].standard;

/** Counts one use, or answers why not: the day's are used up */
export async function takeUse(userId: string, use: Use): Promise<string | null> {
  const today = await db.get<{ n: number | string }>('SELECT COUNT(*) AS n FROM uses WHERE user_id = ? AND kind = ? AND created_at > ?', userId, use, ago(24 * 60));
  if (Number(today?.n) >= usesADay(use)) return A_DAY[use].full;
  await db.run('INSERT INTO uses (user_id, kind, created_at) VALUES (?, ?, ?)', userId, use, now());
  return null;
}

export interface Drawing { id: string; type: string; image: string }

/** The address a drawing is served from, as answers link to it */
export const drawingPath = (id: string) => `/api/drawings/${id}`;
export const DRAWING_ID = /^d_[a-f0-9]{32}$/;

/** The picture's line in the answer: what was asked for, without anything that would break the link */
export const drawingLine = (prompt: string, id: string) =>
  `![${prompt.replace(/[\[\]\n\r]+/g, ' ').slice(0, 200).trim()}](${drawingPath(id)})`;

export async function keepDrawing(userId: string, chatId: string, prompt: string, made: { image: string; type: string }): Promise<string> {
  const id = newId('d');
  await db.run('INSERT INTO drawings (id, user_id, chat_id, prompt, type, image, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', id, userId, chatId, prompt, made.type, made.image, now());
  return id;
}

/** One of this person's drawings; nobody else's */
export const getDrawing = (userId: string, id: string) =>
  db.get<Drawing>('SELECT id, type, image FROM drawings WHERE id = ? AND user_id = ?', id, userId);
