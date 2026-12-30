/**
 * One Telegram update, from Vesper's side: the same agents, chats, memory and limits as the web app.
 *
 * Someone new shares their phone number once (Telegram confirms it's theirs), so they're the same
 * person on the web. Then:
 *   text            a question, answered in the chat they're in
 *   a photo         a question about it (the caption, or "What's in this picture?")
 *   a voice note    a question by voice: it's written down, then answered
 *   /draw …         a picture
 *   /research …     a report, like Deep research on the web
 *   /new            a new chat, /mood fun|straight, /help, /stop (unlink this account)
 */
import { askVesper, canSee, lookAt } from '../ask';
import { beginAnswer, ChatError, endAnswer, keepSeen, type Kind, tidyCounts } from '../chats';
import { MOST_PICTURE_CHARS, MOST_THUMB_CHARS } from '../look';
import { draw, MediaError, MOST_PROMPT, transcribe } from '../media';
import { drawingLine, keepDrawing, takeUse } from '../uses';
import type { User } from '../session';
import { download, keepTyping, sendMessage, sendPhoto } from './api';
import { escapeHtml, telegramMessages } from './format';
import { firstTime, linkByPhone, linkOf, setChat, setMood, unlink, type Link } from './links';

const MOST_CHARS = 4000;

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
}

interface TelegramMessage {
  message_id: number;
  chat: { id: number; type: string };
  from?: { id: number; is_bot?: boolean; first_name?: string };
  text?: string;
  caption?: string;
  photo?: Array<{ file_id: string; width: number; height: number; file_size?: number }>;
  voice?: { file_id: string; mime_type?: string; duration?: number; file_size?: number };
  audio?: { file_id: string; mime_type?: string; duration?: number; file_size?: number };
  contact?: { phone_number: string; user_id?: number };
}

const SHARE = {
  reply_markup: { keyboard: [[{ text: '📱 Share my number', request_contact: true }]], resize_keyboard: true, one_time_keyboard: true },
};
const NO_KEYBOARD = { reply_markup: { remove_keyboard: true } };

const HELP = [
  'Ask me anything: I search the web as we talk, and show you where I read it.',
  '',
  '📷 Send a photo and ask about it.',
  '🎤 Send a voice note to ask by voice.',
  '/draw a lion in kente cloth: I draw it.',
  '/research cocoa prices this year: a short report with sources.',
  '/new starts a new chat. /mood straight or /mood fun changes how I talk.',
  '',
  'Your chats are on the web too, and what I remember about you is the same there.',
].join('\n');

/** What people see when something fails: the details are in the server's log */
function friendly(message: string): string {
  if (/rate|limit|quota|429|busy/i.test(message)) return 'Vesper is very busy right now. Try again in a minute.';
  if (/ECONNREFUSED|fetch failed|agent server/i.test(message)) return "Vesper can't think right now: its agent server isn't answering.";
  if (/look agent|vision|images/i.test(message)) return "Vesper couldn't look at that picture. Try another, or ask without it.";
  return "Vesper couldn't finish that answer. Try again.";
}

const say = (chatId: number, text: string, extra?: Record<string, unknown>) => sendMessage(chatId, escapeHtml(text), extra);

/** Handles an update once: Telegram sends one again when it doesn't hear back in time */
export async function handleUpdate(update: TelegramUpdate): Promise<void> {
  if (!await firstTime(update.update_id)) return;
  if (Math.random() < 0.01) void tidyCounts().catch(() => {});
  const message = update.message;
  // Private chats only: in a group, everyone would share one person's chats and memory
  if (!message?.from || message.from.is_bot || message.chat.type !== 'private') return;
  const chat = message.chat.id;
  const telegramId = message.from.id;

  if (message.contact) {
    // A contact card can be anyone's: only the sender's own number links the account
    if (message.contact.user_id !== telegramId) { await say(chat, 'Share your own number with the button below.', SHARE); return; }
    const user = await linkByPhone(telegramId, message.contact.phone_number);
    if (!user) { await say(chat, "Vesper can't take that number. Try another account.", NO_KEYBOARD); return; }
    await say(chat, `You're in. Same chats and memory as on the web, with ${user.phone}.\n\n${HELP}`, NO_KEYBOARD);
    return;
  }

  const link = await linkOf(telegramId);
  if (!link) {
    await say(chat, "Hi, I'm Vesper. Share your phone number once, so I know you here and on the web.", SHARE);
    return;
  }

  const text = (message.text ?? message.caption ?? '').trim();
  const command = text.match(/^\/(\w+)(?:@\w+)?\s*([\s\S]*)$/);
  if (command && !message.photo) {
    const [, name, rest] = command;
    const arg = rest.trim();
    switch (name.toLowerCase()) {
      case 'start': case 'help': await say(chat, HELP); return;
      case 'new': await setChat(telegramId, null); await say(chat, 'New chat. What would you like to know?'); return;
      case 'mood':
        if (arg !== 'fun' && arg !== 'straight') { await say(chat, `You're on ${link.user.mood}. Send /mood fun or /mood straight.`); return; }
        await setMood(link.user.id, arg);
        await say(chat, arg === 'fun' ? '✦ Fun it is.' : 'Straight it is.');
        return;
      case 'stop': await unlink(telegramId); await say(chat, "Done: this Telegram account isn't linked any more. Your chats stay on the web.", SHARE); return;
      case 'draw': await drawFor(chat, telegramId, link, arg); return;
      case 'research':
        if (!arg) { await say(chat, 'What should I research? For example: /research cocoa prices this year'); return; }
        await answerFor(chat, telegramId, link, arg, { kind: 'research' });
        return;
      default: await say(chat, `I don't know /${name}. ${HELP}`); return;
    }
  }

  if (message.photo?.length) { await pictureFor(chat, telegramId, link, message.photo, text); return; }
  const voice = message.voice ?? message.audio;
  if (voice) { await voiceFor(chat, telegramId, link, voice); return; }
  if (text) { await answerFor(chat, telegramId, link, text); return; }
  await say(chat, 'I can read text, photos and voice notes.');
}

/** Asks in the chat they're in (a new one when it's gone), then sends the answer */
async function answerFor(chat: number, telegramId: number, link: Link, question: string, options: { kind?: Kind; image?: string; thumb?: string } = {}) {
  if (question.length > MOST_CHARS) { await say(chat, `Keep it under ${MOST_CHARS} characters.`); return; }
  const kind = options.kind ?? 'answer';
  const user = link.user;
  let started;
  try {
    started = await begin(telegramId, link, question, { kind, picture: options.thumb });
  } catch (err) {
    if (err instanceof ChatError) { await say(chat, err.message); return; }
    throw err;
  }
  const { chat: vesperChat, history, questionId } = started;
  const stop = keepTyping(chat);
  if (kind === 'research') void say(chat, 'Researching: a few searches and pages, about a minute.').catch(() => {});
  let written = '';
  let failure = '';
  try {
    const signal = AbortSignal.timeout(kind === 'research' ? 300_000 : 150_000);
    let picture: string | undefined;
    if (options.image) {
      picture = await lookAt({ userId: user.id, image: options.image, question, signal });
      await keepSeen(questionId, picture);
    }
    for await (const event of askVesper({ userId: user.id, question, history, mood: user.mood, kind, picture, channel: 'telegram', signal })) {
      if (event.kind === 'text') written += event.text;
      else if (event.kind === 'error') failure = event.message;
    }
    if (!written && !failure) failure = 'empty answer';
  } catch (err) {
    failure = (err as Error).message;
    console.error('[vesper] telegram:', failure);
  } finally {
    stop();
    await endAnswer(vesperChat.id, written, user.mood, Boolean(failure) && !written, kind).catch(err => console.error('[vesper] keeping the answer:', err.message));
  }
  if (written) for (const piece of telegramMessages(written)) await sendMessage(chat, piece);
  if (failure) await say(chat, friendly(failure));
}

/** beginAnswer in the chat Telegram is on; a new chat when that one was deleted on the web */
async function begin(telegramId: number, link: Link, question: string, options: { kind?: Kind; picture?: string }) {
  try {
    const started = await beginAnswer(link.user.id, link.chatId ?? undefined, question, link.user.mood, options);
    if (started.created) await setChat(telegramId, started.chat.id);
    return started;
  } catch (err) {
    if (!(err instanceof ChatError) || err.status !== 404) throw err;
    const started = await beginAnswer(link.user.id, undefined, question, link.user.mood, options);
    await setChat(telegramId, started.chat.id);
    return started;
  }
}

async function pictureFor(chat: number, telegramId: number, link: Link, sizes: NonNullable<TelegramMessage['photo']>, caption: string) {
  if (!canSee()) { await say(chat, "Vesper can't see pictures here yet."); return; }
  // Telegram sends each photo in several sizes, smallest first: one to look at, and a small one for the web's chat
  const big = [...sizes].reverse().find(s => Math.max(s.width, s.height) <= 1280 && (s.file_size ?? 0) <= MOST_PICTURE_CHARS * 0.7) ?? sizes[0];
  const small = sizes.find(s => Math.max(s.width, s.height) >= 200 && (s.file_size ?? 0) <= MOST_THUMB_CHARS * 0.7) ?? sizes[0];
  const asData = async (fileId: string) => `data:image/jpeg;base64,${Buffer.from(await download(fileId)).toString('base64')}`;
  let image: string;
  let thumb: string | undefined;
  try {
    image = await asData(big.file_id);
    thumb = small.file_id === big.file_id ? undefined : await asData(small.file_id);
  } catch (err) {
    console.error('[vesper] telegram photo:', (err as Error).message);
    await say(chat, "Vesper couldn't get that photo. Try sending it again.");
    return;
  }
  if (image.length > MOST_PICTURE_CHARS) { await say(chat, 'That photo is too big. Try a smaller one.'); return; }
  if (thumb && thumb.length > MOST_THUMB_CHARS) thumb = undefined;
  await answerFor(chat, telegramId, link, caption || "What's in this picture?", { image, thumb });
}

async function voiceFor(chat: number, telegramId: number, link: Link, voice: NonNullable<TelegramMessage['voice']>) {
  if ((voice.duration ?? 0) > 180) { await say(chat, 'Keep voice notes under three minutes.'); return; }
  const full = await takeUse(link.user.id, 'listen');
  if (full) { await say(chat, full); return; }
  const stop = keepTyping(chat);
  let heard: string;
  try {
    const audio = await download(voice.file_id);
    const type = voice.mime_type || 'audio/ogg';
    heard = await transcribe(new Blob([audio as unknown as BlobPart], { type }), /mpeg|mp3/.test(type) ? 'voice.mp3' : /mp4|m4a/.test(type) ? 'voice.m4a' : 'voice.ogg');
  } catch (err) {
    stop();
    if (err instanceof MediaError) { await say(chat, err.message); return; }
    console.error('[vesper] telegram voice:', (err as Error).message);
    await say(chat, "Vesper couldn't make out that voice note. Try again.");
    return;
  }
  stop();
  if (!heard) { await say(chat, "Vesper didn't hear anything. Try again, a little closer."); return; }
  await sendMessage(chat, `🎤 <i>${escapeHtml(heard)}</i>`);
  await answerFor(chat, telegramId, link, heard);
}

async function drawFor(chat: number, telegramId: number, link: Link, prompt: string) {
  if (!prompt) { await say(chat, 'What should I draw? For example: /draw a lion in kente cloth, watercolour'); return; }
  if (prompt.length > MOST_PROMPT) { await say(chat, `Keep it under ${MOST_PROMPT} characters.`); return; }
  const user: User = link.user;
  const full = await takeUse(user.id, 'draw');
  if (full) { await say(chat, full); return; }
  let started;
  try {
    started = await begin(telegramId, link, `🎨 Draw: ${prompt}`, {});
  } catch (err) {
    if (err instanceof ChatError) { await say(chat, err.message); return; }
    throw err;
  }
  const stop = keepTyping(chat, 'upload_photo');
  let text = '';
  try {
    const made = await draw(prompt);
    text = drawingLine(prompt, await keepDrawing(user.id, started.chat.id, prompt, made));
    stop();
    await sendPhoto(chat, Buffer.from(made.image, 'base64'), made.type, `🎨 ${prompt}`);
  } catch (err) {
    stop();
    if (!(err instanceof MediaError)) console.error('[vesper] telegram draw:', (err as Error).message);
    await say(chat, err instanceof MediaError ? err.message : "Vesper couldn't draw that. Try again.");
  } finally {
    await endAnswer(started.chat.id, text, user.mood, !text).catch(err => console.error('[vesper] keeping the drawing:', err.message));
  }
}
