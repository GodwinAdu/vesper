/**
 * POST /api/chat { chatId?, text, mood, kind?, image?, thumb? }: asks Vesper, and streams the answer
 * back as lines of JSON. kind "research" asks the Research agent for a report; image (a data URI the
 * browser made small) is described by the Look agent first, and thumb is the copy kept in the chat.
 *
 *   {"type":"chat","id","title"}  the chat (a new one when chatId was absent)
 *   {"type":"status","text"}      what Vesper is doing ("Searching the web: …")
 *   {"type":"text","text"}        a piece of the answer
 *   {"type":"error","message"}    it stopped; what was written so far is kept
 *   {"type":"done"}
 */
import { askVesper, canSee, lookAt } from '@/lib/ask';
import { beginAnswer, ChatError, endAnswer, keepSeen, type Kind } from '@/lib/chats';
import { MOST_THUMB_CHARS, pictureOk } from '@/lib/look';
import { currentUser } from '@/lib/session';
import { isMood } from '@/lib/vesper';

export const dynamic = 'force-dynamic';
const MOST_CHARS = 4000;

const refuse = (status: number, message: string) => Response.json({ error: message }, { status });

/** Another site's page can't post here as someone: the session cookie is SameSite=Lax, and the origin must be ours */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  try { return new URL(origin).host === host; } catch { return false; }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return refuse(403, 'Not from this site');
  const user = await currentUser();
  if (!user) return refuse(401, 'Sign in first');
  const body = await request.json().catch(() => null) as { chatId?: unknown; text?: unknown; mood?: unknown; kind?: unknown; image?: unknown; thumb?: unknown } | null;
  const image = body?.image ?? undefined;
  if (image !== undefined && !pictureOk(image)) return refuse(400, 'Send a JPEG, PNG or WebP picture under 900 KB');
  if (image && !canSee()) return refuse(400, "Vesper can't see pictures here yet");
  const thumb = pictureOk(body?.thumb, MOST_THUMB_CHARS) ? body.thumb : undefined;
  const question = (typeof body?.text === 'string' ? body.text.trim() : '') || (image ? "What's in this picture?" : '');
  if (!question) return refuse(400, 'Write a question');
  if (question.length > MOST_CHARS) return refuse(400, `Keep it under ${MOST_CHARS} characters`);
  const mood = isMood(body?.mood) ? body.mood : user.mood;
  const chatId = typeof body?.chatId === 'string' && body.chatId ? body.chatId : undefined;
  const kind: Kind = body?.kind === 'research' ? 'research' : 'answer';

  let started;
  try {
    started = await beginAnswer(user.id, chatId, question, mood, { kind, picture: thumb });
  } catch (err) {
    if (err instanceof ChatError) return refuse(err.status, err.message);
    throw err;
  }
  const { chat, history, questionId } = started;
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: Record<string, unknown>) => {
        try { controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`)); } catch { /* the reader left */ }
      };
      send({ type: 'chat', id: chat.id, title: chat.title });
      let written = '';
      let failed = false;
      try {
        let picture: string | undefined;
        if (image) {
          send({ type: 'status', text: 'Looking at your picture' });
          picture = await lookAt({ userId: user.id, image, question, signal: request.signal });
          await keepSeen(questionId, picture);
        }
        for await (const event of askVesper({ userId: user.id, question, history, mood, kind, picture, signal: request.signal })) {
          if (event.kind === 'text') {
            written += event.text;
            send({ type: 'text', text: event.text });
          } else if (event.kind === 'status') {
            send({ type: 'status', text: event.text });
          } else {
            failed = true;
            send({ type: 'error', message: friendly(event.message) });
          }
        }
        if (!written && !failed) {
          failed = true;
          send({ type: 'error', message: friendly('empty answer') });
        }
      } catch (err) {
        // Stopped by the person: what was written is kept, as it is
        if (!request.signal.aborted) {
          failed = true;
          console.error('[vesper]', (err as Error).message);
          send({ type: 'error', message: friendly((err as Error).message) });
        }
      } finally {
        await endAnswer(chat.id, written, mood, failed && !written, kind).catch(err => console.error('[vesper] keeping the answer:', err.message));
        send({ type: 'done' });
        try { controller.close(); } catch { /* already closed */ }
      }
    },
  });
  return new Response(stream, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' } });
}

/** What people see when an answer fails: the details are in the server's log */
function friendly(message: string): string {
  if (/rate|limit|quota|429|busy/i.test(message)) return 'Vesper is very busy right now. Try again in a minute.';
  if (/ECONNREFUSED|fetch failed|agent server/i.test(message)) return "Vesper can't think right now: its agent server isn't answering.";
  if (/look agent|vision|images/i.test(message)) return "Vesper couldn't look at that picture. Try another, or ask without it.";
  return "Vesper couldn't finish that answer. Try again.";
}
