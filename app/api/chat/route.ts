/**
 * POST /api/chat { chatId?, text, mood }: asks Vesper, and streams the answer back as lines of JSON:
 *   {"type":"chat","id","title"}  the chat (a new one when chatId was absent)
 *   {"type":"status","text"}      what Vesper is doing ("Searching the web: …")
 *   {"type":"text","text"}        a piece of the answer
 *   {"type":"error","message"}    it stopped; what was written so far is kept
 *   {"type":"done"}
 */
import { askVesper } from '@/lib/ask';
import { beginAnswer, ChatError, endAnswer } from '@/lib/chats';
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
  const body = await request.json().catch(() => null) as { chatId?: unknown; text?: unknown; mood?: unknown } | null;
  const question = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!question) return refuse(400, 'Write a question');
  if (question.length > MOST_CHARS) return refuse(400, `Keep it under ${MOST_CHARS} characters`);
  const mood = isMood(body?.mood) ? body.mood : user.mood;
  const chatId = typeof body?.chatId === 'string' && body.chatId ? body.chatId : undefined;

  let started;
  try {
    started = await beginAnswer(user.id, chatId, question, mood);
  } catch (err) {
    if (err instanceof ChatError) return refuse(err.status, err.message);
    throw err;
  }
  const { chat, history } = started;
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
        for await (const event of askVesper({ userId: user.id, question, history, mood, signal: request.signal })) {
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
        await endAnswer(chat.id, written, mood, failed && !written).catch(err => console.error('[vesper] keeping the answer:', err.message));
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
  return "Vesper couldn't finish that answer. Try again.";
}
