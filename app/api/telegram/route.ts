/**
 * POST /api/telegram: Telegram's webhook (set with `npm run telegram -- hook <url>`). Only Telegram
 * knows the secret in X-Telegram-Bot-Api-Secret-Token. It's answered at once and the update handled
 * after, since an answer can take a minute and Telegram sends an update again when it waits too long.
 */
import { timingSafeEqual } from 'node:crypto';
import { after } from 'next/server';
import { telegramReady, webhookSecret } from '@/lib/telegram/api';
import { handleUpdate, type TelegramUpdate } from '@/lib/telegram/handle';

export const dynamic = 'force-dynamic';
const MOST_BYTES = 1024 * 1024;

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function POST(request: Request) {
  if (!telegramReady()) return new Response('Not found', { status: 404 });
  if (!same(request.headers.get('x-telegram-bot-api-secret-token') ?? '', webhookSecret())) return new Response('Forbidden', { status: 403 });
  if (Number(request.headers.get('content-length')) > MOST_BYTES) return new Response('Too large', { status: 413 });
  const update = await request.json().catch(() => null) as TelegramUpdate | null;
  if (!update || typeof update.update_id !== 'number') return new Response('Bad update', { status: 400 });
  after(async () => {
    try {
      await handleUpdate(update);
    } catch (err) {
      console.error('[vesper] telegram update:', (err as Error).message);
    }
  });
  return new Response('ok');
}
