/** POST /api/voice/speak { text }: the text read aloud, as audio */
import { guard, refuse } from '@/lib/guard';
import { MediaError, speak } from '@/lib/media';
import { takeUse } from '@/lib/uses';

export const dynamic = 'force-dynamic';
const MOST_CHARS = 20_000;

export async function POST(request: Request) {
  const { user, refusal } = await guard(request);
  if (!user) return refusal;
  const body = await request.json().catch(() => null) as { text?: unknown } | null;
  const text = typeof body?.text === 'string' ? body.text : '';
  if (!text.trim()) return refuse(400, 'There is nothing to read aloud.');
  if (text.length > MOST_CHARS) return refuse(400, 'That is too long to read aloud.');
  const full = await takeUse(user.id, 'speak');
  if (full) return refuse(429, full);
  try {
    const { audio, type } = await speak(text);
    return new Response(audio, { headers: { 'content-type': type, 'cache-control': 'no-store' } });
  } catch (err) {
    if (err instanceof MediaError) return refuse(err.status, err.message);
    throw err;
  }
}
