/**
 * Telegram's Bot API, the few calls Vesper makes. TELEGRAM_BOT_TOKEN comes from BotFather; the
 * webhook's secret is made from it, so there's nothing else to set.
 */
import { createHash } from 'node:crypto';

const API = 'https://api.telegram.org';
/** Telegram lets a bot download files up to 20 MB */
export const MOST_FILE_BYTES = 20 * 1024 * 1024;

export const telegramReady = () => Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim());
const token = () => {
  const value = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!value) throw new Error('Set TELEGRAM_BOT_TOKEN (from BotFather) for Telegram');
  return value;
};

/** What Telegram sends with every update (X-Telegram-Bot-Api-Secret-Token): only it knows the token */
export const webhookSecret = () => createHash('sha256').update(`vesper-telegram:${token()}`).digest('hex');

export class TelegramError extends Error {
  constructor(message: string, readonly code: number) { super(message); }
}

/** One Bot API call. Its error text never holds the token */
export async function bot<T = unknown>(method: string, body?: Record<string, unknown> | FormData, ms = 30_000): Promise<T> {
  const form = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(`${API}/bot${token()}/${method}`, {
      method: 'POST',
      ...(body && { body: form ? body : JSON.stringify(body) }),
      headers: form || !body ? undefined : { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(ms),
    });
  } catch (err) {
    throw new TelegramError(`Telegram ${method}: ${(err as Error).name === 'TimeoutError' ? 'timed out' : 'not reachable'}`, 0);
  }
  const data = await res.json().catch(() => ({})) as { ok?: boolean; result?: T; description?: string; error_code?: number };
  if (!data.ok) throw new TelegramError(`Telegram ${method}: ${data.description ?? res.status}`, data.error_code ?? res.status);
  return data.result as T;
}

/** A file someone sent (a photo, a voice note), as bytes */
export async function download(fileId: string): Promise<Uint8Array> {
  const file = await bot<{ file_path?: string; file_size?: number }>('getFile', { file_id: fileId });
  if (!file.file_path) throw new TelegramError('Telegram getFile: no path', 400);
  if ((file.file_size ?? 0) > MOST_FILE_BYTES) throw new TelegramError('Telegram getFile: too big', 400);
  const res = await fetch(`${API}/file/bot${token()}/${file.file_path}`, { signal: AbortSignal.timeout(60_000) }).catch(() => null);
  if (!res?.ok) throw new TelegramError('Telegram file: not downloaded', res?.status ?? 0);
  return new Uint8Array(await res.arrayBuffer());
}

/** A message in Telegram's HTML, without link previews */
export const sendMessage = (chatId: number, html: string, extra: Record<string, unknown> = {}) =>
  bot('sendMessage', { chat_id: chatId, text: html, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...extra });

export const sendPhoto = (chatId: number, image: Uint8Array, type: string, caption: string) => {
  const form = new FormData();
  form.set('chat_id', String(chatId));
  form.set('caption', caption.slice(0, 1000));
  form.set('photo', new Blob([image as unknown as BlobPart], { type }), `drawing.${type.split('/')[1] || 'png'}`);
  return bot('sendPhoto', form, 60_000);
};

/**
 * "Vesper is typing…" until stop() is called: Telegram shows it for 5 seconds, so it's sent again
 * every 4.
 */
export function keepTyping(chatId: number, action: 'typing' | 'upload_photo' = 'typing'): () => void {
  const send = () => { void bot('sendChatAction', { chat_id: chatId, action }).catch(() => {}); };
  send();
  const timer = setInterval(send, 4000);
  return () => clearInterval(timer);
}
