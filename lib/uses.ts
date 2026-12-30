/**
 * How much of each costly thing a person may use in a day: listening, speaking and drawing, on top
 * of the answers chats.ts counts. Drawings are kept with their chat and served only to their owner.
 */
import { ago, db, newId, now } from './db';

export type Use = 'listen' | 'speak' | 'draw' | 'ussd' | 'briefing' | 'briefing-now';

const A_DAY: Record<Use, { env: string; standard: number; full: string }> = {
  listen: { env: 'VESPER_LISTENS_A_DAY', standard: 100, full: "That's all Vesper can listen to for you today. Type instead, or come back tomorrow." },
  speak: { env: 'VESPER_READS_A_DAY', standard: 100, full: "That's all Vesper can read aloud for you today. Come back tomorrow." },
  draw: { env: 'VESPER_DRAWINGS_A_DAY', standard: 10, full: "That's all the pictures Vesper can draw for you today. Come back tomorrow." },
  // Each USSD answer is an SMS, paid from message credit
  ussd: { env: 'VESPER_USSD_A_DAY', standard: 5, full: "That's all Vesper can answer by SMS for you today. Dial again tomorrow." },
  // Briefings by SMS (paid), and ones made at once with "Try it now"
  briefing: { env: 'VESPER_BRIEFING_SMS_A_PERSON', standard: 2, full: "That's all the briefings Vesper can text you today." },
  'briefing-now': { env: 'VESPER_BRIEFINGS_NOW_A_DAY', standard: 2, full: "That's all the briefings you can try today. Your next one comes at its hour." },
};

export const usesADay = (use: Use) => Number(process.env[A_DAY[use].env]) || A_DAY[use].standard;

/** Counts one use, or answers why not: the day's are used up (for this person, or, given, for everyone) */
export async function takeUse(userId: string, use: Use, everyone?: { most: number; full: string }): Promise<string | null> {
  if (everyone) {
    const all = await db.get<{ n: number | string }>('SELECT COUNT(*) AS n FROM uses WHERE kind = ? AND created_at > ?', use, ago(24 * 60));
    if (Number(all?.n) >= everyone.most) return everyone.full;
  }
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

/** A drawing whoever asks may see: check that first (a shared chat's, lib/shares.ts) */
export const drawingById = (id: string) =>
  db.get<Drawing>('SELECT id, type, image FROM drawings WHERE id = ?', id);
