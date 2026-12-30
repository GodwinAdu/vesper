/**
 * POST /api/kernova/whatsapp: Kernova's WhatsApp events (messages people send to the business's
 * number, and statuses), signed with KERNOVA_APP_KEY. Answered 2xx at once, so Kernova doesn't send it
 * again; the reply is written after (lib/whatsapp.ts).
 */
import { after } from 'next/server';
import { kernovaSent } from '@/lib/kernova';
import { handleEvent, type WhatsAppEvent } from '@/lib/whatsapp';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > 256 * 1024) return new Response('Too large', { status: 413 });
  if (!kernovaSent(raw, request.headers.get('kernova-signature'))) return new Response('Not from Kernova', { status: 401 });
  let event: WhatsAppEvent;
  try { event = JSON.parse(raw); } catch { return new Response('Bad event', { status: 400 }); }
  if (typeof event?.id !== 'string' || typeof event.type !== 'string') return new Response('Bad event', { status: 400 });
  if (event.type === 'whatsapp.message') {
    after(async () => {
      try { await handleEvent(event); } catch (err) { console.error('[vesper] whatsapp event:', (err as Error).message); }
    });
  }
  return new Response(null, { status: 204 });
}
