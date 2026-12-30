/** POST /api/voice/listen, multipart with `audio`: what was said, as { text } */
import { guard, refuse } from '@/lib/guard';
import { MediaError, transcribe } from '@/lib/media';
import { takeUse } from '@/lib/uses';

export const dynamic = 'force-dynamic';
const MOST_BYTES = 10 * 1024 * 1024;

export async function POST(request: Request) {
  const { user, refusal } = await guard(request);
  if (!user) return refusal;
  if (Number(request.headers.get('content-length')) > MOST_BYTES + 64 * 1024) return refuse(413, 'Keep recordings under a few minutes');
  const form = await request.formData().catch(() => null);
  const audio = form?.get('audio');
  if (!(audio instanceof Blob) || !audio.size) return refuse(400, 'Send a recording');
  if (audio.size > MOST_BYTES) return refuse(413, 'Keep recordings under a few minutes');
  if (!/^audio\/|^video\/webm/.test(audio.type)) return refuse(415, 'That is not a recording');
  const full = await takeUse(user.id, 'listen');
  if (full) return refuse(429, full);
  try {
    const ext = /mp4|m4a|aac/.test(audio.type) ? 'm4a' : /ogg/.test(audio.type) ? 'ogg' : /wav/.test(audio.type) ? 'wav' : 'webm';
    return Response.json({ text: await transcribe(audio, `recording.${ext}`) });
  } catch (err) {
    if (err instanceof MediaError) return refuse(err.status, err.message);
    throw err;
  }
}
