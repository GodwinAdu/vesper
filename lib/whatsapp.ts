/**
 * Vesper on WhatsApp, through Kernova's WhatsApp service: messages to the business's number come as
 * signed events (POST /api/kernova/whatsapp), and replies go with one call. WhatsApp vouches for the
 * sender's number, so they're the same person as on the web with that number.
 *
 * Kernova passes on words only (a photo's caption, not the photo), and can't send pictures yet, so
 * here Vesper answers text: questions, `research …`, `new`, `mood fun|straight` and `help`.
 */
import { askVesper } from './ask';
import { beginAnswer, ChatError, endAnswer, tidyCounts, type Kind } from './chats';
import { db, now } from './db';
import { messages, messagesReady } from './kernova';
import { phoneNumber } from './sign-in';
import type { User } from './session';
import { sourcesOf } from './telegram/format';
import { userForPhone } from './users';

/** WhatsApp's most for one message, with room to spare */
const MOST_CHARS = 3800;
const MOST_QUESTION = 4000;

export interface WhatsAppEvent {
  id: string;
  type: string;
  message?: { from?: string; type?: string; text?: string | null; direction?: string };
}

const HELP = [
  "I'm Vesper: ask me anything, and I search the web as we talk, with my sources.",
  '',
  '*research* cocoa prices this year: a short report with sources',
  '*new*: start a new chat',
  '*mood straight* or *mood fun*: how I talk',
  '',
  'Your chats are on the web too, when you sign in with this number. Photos, voice notes and drawings work there and on Telegram.',
].join('\n');

/** True the first time an event comes: Kernova sends it again when it doesn't hear back */
export async function firstTime(eventId: string): Promise<boolean> {
  return await db.run('INSERT INTO events_seen (id, created_at) VALUES (?, ?) ON CONFLICT (id) DO NOTHING', `wa:${eventId}`, now()) > 0;
}

export async function sendWhatsApp(to: string, text: string) {
  if (!messagesReady()) {
    console.log(`[vesper] WhatsApp to ${to.slice(0, 6)}…${to.slice(-2)}: ${text}`);
    return;
  }
  await messages('/whatsapp', { to, text });
}

/** Vesper's Markdown in WhatsApp's own marks (*bold*, _italic_, ```code```), the sources as plain links */
export function whatsappText(answer: string): string {
  const sources = sourcesOf(answer);
  const at = answer.lastIndexOf('**Sources**');
  let body = (at >= 0 ? answer.slice(0, at) : answer).trim();
  body = body
    .replace(/^#{1,4}\s+(.*)$/gm, '*$1*')
    .replace(/\*\*([^*\n]+)\*\*/g, '*$1*')
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1 ($2)')
    .replace(/^(\s*)[-+]\s+/gm, '$1• ')
    .replace(/【(\d{1,2})】/g, '[$1]');
  if (!sources.size) return body;
  const list = [...sources].map(([n, url]) => `${n}. ${url}`).join('\n');
  return `${body}\n\n*Sources*\n${list}`;
}

/** A long answer in messages WhatsApp takes, cut between paragraphs where it can */
export function pieces(text: string): string[] {
  const out: string[] = [];
  let current = '';
  for (const para of text.split(/\n{2,}/)) {
    for (let rest = para; rest; ) {
      const room = MOST_CHARS - (current ? current.length + 2 : 0);
      if (rest.length <= room) { current = current ? `${current}\n\n${rest}` : rest; rest = ''; continue; }
      if (current) { out.push(current); current = ''; continue; }
      const at = rest.lastIndexOf(' ', MOST_CHARS);
      const cut = at > MOST_CHARS / 2 ? at : MOST_CHARS;
      out.push(rest.slice(0, cut));
      rest = rest.slice(cut).trimStart();
    }
  }
  if (current) out.push(current);
  return out;
}

const chatOf = async (userId: string) => (await db.get<{ chat_id: string | null }>('SELECT chat_id FROM whatsapp_chats WHERE user_id = ?', userId))?.chat_id ?? null;
const setChat = (userId: string, chatId: string | null) =>
  db.run('INSERT INTO whatsapp_chats (user_id, chat_id, created_at) VALUES (?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET chat_id = excluded.chat_id', userId, chatId, now());

function friendly(message: string): string {
  if (/rate|limit|quota|429|busy/i.test(message)) return 'Vesper is very busy right now. Try again in a minute.';
  if (/ECONNREFUSED|fetch failed|agent server/i.test(message)) return "Vesper can't think right now. Try again in a while.";
  return "Vesper couldn't finish that answer. Try again.";
}

/** One event from Kernova: a message people sent is answered; statuses and checks need nothing */
export async function handleEvent(event: WhatsAppEvent): Promise<void> {
  if (event.type !== 'whatsapp.message' || event.message?.direction === 'outgoing') return;
  if (!await firstTime(event.id)) return;
  if (Math.random() < 0.01) void tidyCounts().catch(() => {});
  const phone = phoneNumber(event.message?.from ?? '');
  if (!phone) return;
  const text = (event.message?.text ?? '').trim();
  if (!text) {
    await sendWhatsApp(phone, "I can only read words here. Send photos and voice notes on the web or on Telegram, or write your question.");
    return;
  }
  const user = await userForPhone(phone);
  const words = text.replace(/^\//, '');
  const [first, ...rest] = words.split(/\s+/);
  const arg = rest.join(' ').trim();
  switch (first.toLowerCase()) {
    case 'help': case 'start': if (!arg) { await sendWhatsApp(phone, HELP); return; } break;
    case 'new': if (!arg) { await setChat(user.id, null); await sendWhatsApp(phone, 'New chat. What would you like to know?'); return; } break;
    case 'mood':
      if (arg === 'fun' || arg === 'straight') {
        await db.run('UPDATE users SET mood = ? WHERE id = ?', arg, user.id);
        await sendWhatsApp(phone, arg === 'fun' ? '✦ Fun it is.' : 'Straight it is.');
        return;
      }
      break;
    case 'research': if (arg) { await answer(phone, user, arg, 'research'); return; } break;
    case 'draw': await sendWhatsApp(phone, "I can't send pictures on WhatsApp yet. Ask me to draw on the web or on Telegram."); return;
  }
  await answer(phone, user, text, 'answer');
}

async function answer(phone: string, user: User, question: string, kind: Kind) {
  if (question.length > MOST_QUESTION) { await sendWhatsApp(phone, `Keep it under ${MOST_QUESTION} characters.`); return; }
  let started;
  try {
    const chatId = await chatOf(user.id);
    try {
      started = await beginAnswer(user.id, chatId ?? undefined, question, user.mood, { kind });
    } catch (err) {
      if (!(err instanceof ChatError) || err.status !== 404) throw err;
      started = await beginAnswer(user.id, undefined, question, user.mood, { kind });
    }
    if (started.created) await setChat(user.id, started.chat.id);
  } catch (err) {
    if (err instanceof ChatError) { await sendWhatsApp(phone, err.message); return; }
    throw err;
  }
  if (kind === 'research') await sendWhatsApp(phone, 'Researching: a few searches and pages, about a minute.');
  let written = '';
  let failure = '';
  try {
    for await (const event of askVesper({ userId: user.id, question, history: started.history, mood: user.mood, kind, channel: 'whatsapp', signal: AbortSignal.timeout(kind === 'research' ? 300_000 : 150_000) })) {
      if (event.kind === 'text') written += event.text;
      else if (event.kind === 'error') failure = event.message;
    }
    if (!written && !failure) failure = 'empty answer';
  } catch (err) {
    failure = (err as Error).message;
    console.error('[vesper] whatsapp:', failure);
  } finally {
    await endAnswer(started.chat.id, written, user.mood, Boolean(failure) && !written, kind).catch(err => console.error('[vesper] keeping the answer:', err.message));
  }
  if (written) for (const piece of pieces(whatsappText(written))) await sendWhatsApp(phone, piece);
  if (failure) await sendWhatsApp(phone, friendly(failure));
}
