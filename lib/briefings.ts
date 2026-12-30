/**
 * The daily briefing: each morning, at the hour a person picked, what's new on their topics, kept as a
 * chat and sent where they asked: Telegram, WhatsApp, SMS, or just the web.
 *
 * Kernova's cron calls /api/briefings/run every hour, unsigned, so running is harmless for anyone:
 * it only makes briefings that are due and not made today, and claims each one in the database first,
 * so two runs at once never send one twice.
 */
import { askVesper } from './ask';
import { beginAnswer, ChatError, deleteChat, endAnswer } from './chats';
import { db, now } from './db';
import { messagesReady } from './kernova';
import type { User } from './session';
import { sendMessage } from './telegram/api';
import { escapeHtml, telegramMessages } from './telegram/format';
import { takeUse } from './uses';
import { sendSms, smsText } from './ussd';
import { type Channel, isMood } from './vesper';
import { pieces, sendWhatsApp, whatsappText } from './whatsapp';

export type BriefingChannel = 'web' | 'telegram' | 'whatsapp' | 'sms';
export const CHANNELS: BriefingChannel[] = ['web', 'telegram', 'whatsapp', 'sms'];
export const isBriefingChannel = (v: unknown): v is BriefingChannel => CHANNELS.includes(v as BriefingChannel);

export const MOST_TOPICS = 5;
export const MOST_TOPIC_CHARS = 80;
/** Briefings one run makes; the rest come with the next */
const MOST_A_RUN = 40;
const smsBriefingsADay = () => Number(process.env.VESPER_BRIEFING_SMS_A_DAY) || 100;
/** A briefing that got no answer (a busy model) is tried again at the next runs, this many times */
const RETRIES = 2;

export interface Briefing { topics: string[]; hour: number; channel: BriefingChannel; active: boolean; lastSentOn: string | null }

const today = (at: Date) => at.toISOString().slice(0, 10);

/** Topics as people typed them: one a line, trimmed, at most five */
export function topicsOf(text: string): string[] {
  return [...new Set(text.split(/[\n;]+/).map(t => t.replace(/\s+/g, ' ').trim().slice(0, MOST_TOPIC_CHARS)).filter(Boolean))].slice(0, MOST_TOPICS);
}

export async function getBriefing(userId: string): Promise<Briefing | null> {
  const row = await db.get<{ topics: string; hour: number | string; channel: string; active: number | string; last_sent_on: string | null }>(
    'SELECT topics, hour, channel, active, last_sent_on FROM briefings WHERE user_id = ?', userId);
  if (!row) return null;
  return {
    topics: JSON.parse(row.topics) as string[],
    hour: Number(row.hour),
    channel: isBriefingChannel(row.channel) ? row.channel : 'web',
    active: Number(row.active) === 1,
    lastSentOn: row.last_sent_on,
  };
}

/**
 * Keeps someone's briefing. When its hour has already passed today, the first one comes tomorrow,
 * rather than as soon as it's saved.
 */
export async function saveBriefing(userId: string, b: Pick<Briefing, 'topics' | 'hour' | 'channel' | 'active'>, at = new Date()): Promise<void> {
  const firstTomorrow = b.hour <= at.getUTCHours() ? today(at) : null;
  await db.run(
    `INSERT INTO briefings (user_id, topics, hour, channel, active, last_sent_on, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET topics = excluded.topics, hour = excluded.hour, channel = excluded.channel, active = excluded.active,
       last_sent_on = CASE WHEN briefings.last_sent_on = ? THEN briefings.last_sent_on ELSE excluded.last_sent_on END`,
    userId, JSON.stringify(b.topics), b.hour, b.channel, b.active ? 1 : 0, firstTomorrow, now(), today(at));
}

/** Where a person can get it: Telegram only once their account is linked */
export async function telegramIdOf(userId: string): Promise<number | null> {
  const row = await db.get<{ telegram_id: string }>('SELECT telegram_id FROM telegram_links WHERE user_id = ? ORDER BY created_at DESC LIMIT 1', userId);
  return row ? Number(row.telegram_id) : null;
}

/**
 * Claims the briefings due now (their hour has come today, and none was made today), so no other
 * run makes them too.
 */
export async function claimDue(at = new Date(), most = MOST_A_RUN): Promise<string[]> {
  const day = today(at);
  const due = await db.all<{ user_id: string }>(
    'SELECT user_id FROM briefings WHERE active = 1 AND hour <= ? AND (last_sent_on IS NULL OR last_sent_on <> ?) ORDER BY hour LIMIT ?',
    at.getUTCHours(), day, most);
  const claimed: string[] = [];
  for (const { user_id } of due) {
    // A retry today keeps its count (last_sent_on was cleared); a new day starts again from 0
    if (await db.run(
      'UPDATE briefings SET tries = CASE WHEN last_sent_on IS NULL THEN tries ELSE 0 END, last_sent_on = ? WHERE user_id = ? AND (last_sent_on IS NULL OR last_sent_on <> ?)',
      day, user_id, day)) claimed.push(user_id);
  }
  return claimed;
}

export function briefingQuestion(topics: string[], at: Date): string {
  const day = at.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  return `☀️ My briefing for ${day}: ${topics.join('; ')}. For each, what's new in the last day, in two or three sentences, with sources. If nothing is new on one, say so in a line.`;
}

const channelFor = (c: BriefingChannel): Channel => (c === 'web' ? 'web' : c);

/** Makes one person's briefing, keeps it as a chat, and sends it where they asked */
export async function makeBriefing(userId: string, at = new Date()): Promise<'sent' | 'kept' | 'failed' | 'none'> {
  const briefing = await getBriefing(userId);
  if (!briefing || !briefing.topics.length) return 'none';
  const row = await db.get<{ id: string; phone: string; name: string; mood: string }>('SELECT id, phone, name, mood FROM users WHERE id = ?', userId);
  if (!row) return 'none';
  const user: User = { id: row.id, phone: row.phone, name: row.name, mood: isMood(row.mood) ? row.mood : 'fun' };
  const question = briefingQuestion(briefing.topics, at);

  let started;
  try {
    started = await beginAnswer(user.id, undefined, question, user.mood);
  } catch (err) {
    if (err instanceof ChatError) return 'failed';
    throw err;
  }
  let text = '';
  try {
    for await (const event of askVesper({ userId: user.id, question, history: [], mood: user.mood, channel: channelFor(briefing.channel), signal: AbortSignal.timeout(150_000) })) {
      if (event.kind === 'text') text += event.text;
    }
  } catch (err) {
    console.error('[vesper] briefing:', (err as Error).message);
  } finally {
    await endAnswer(started.chat.id, text, user.mood, !text).catch(err => console.error('[vesper] keeping the briefing:', err.message));
  }
  if (!text) {
    // No empty chat left behind; the next runs try again
    await deleteChat(user.id, started.chat.id).catch(() => {});
    await db.run('UPDATE briefings SET last_sent_on = NULL, tries = tries + 1 WHERE user_id = ? AND tries < ?', user.id, RETRIES);
    return 'failed';
  }
  await db.run('UPDATE briefings SET tries = 0 WHERE user_id = ?', user.id);
  try {
    return await deliver(user, briefing.channel, text) ? 'sent' : 'kept';
  } catch (err) {
    console.error(`[vesper] briefing by ${briefing.channel}:`, (err as Error).message);
    return 'kept';
  }
}

/** Sends a briefing: true when it went, false when it stays on the web only */
async function deliver(user: User, channel: BriefingChannel, text: string): Promise<boolean> {
  switch (channel) {
    case 'web': return false;
    case 'telegram': {
      const telegramId = await telegramIdOf(user.id);
      if (!telegramId) return false;
      const parts = telegramMessages(text);
      parts[0] = `☀️ <b>${escapeHtml('Your briefing')}</b>\n\n${parts[0]}`;
      for (const part of parts) await sendMessage(telegramId, part);
      return true;
    }
    case 'whatsapp': {
      // Only within 24 hours of their last message: otherwise Kernova refuses it (outside_window), and it stays on the web
      if (!messagesReady()) return false;
      for (const part of pieces(`☀️ *Your briefing*\n\n${whatsappText(text)}`)) await sendWhatsApp(user.phone, part);
      return true;
    }
    case 'sms': {
      const full = await takeUse(user.id, 'briefing', { most: smsBriefingsADay(), full: 'all briefing SMS for today' });
      if (full) return false;
      await sendSms(user.phone, smsText(text));
      return true;
    }
  }
}

/** One run of the cron: claims what's due, then makes each in turn */
export async function runDue(at = new Date()): Promise<{ claimed: number; make: () => Promise<void> }> {
  const claimed = await claimDue(at);
  return {
    claimed: claimed.length,
    make: async () => {
      for (const userId of claimed) {
        try { await makeBriefing(userId, at); } catch (err) { console.error('[vesper] briefing:', (err as Error).message); }
      }
    },
  };
}
