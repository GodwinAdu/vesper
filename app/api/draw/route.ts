/**
 * POST /api/draw { chatId?, prompt, mood }: draws a picture in the chat (a new one when chatId is
 * absent). The request and the picture are kept like a question and its answer:
 *   { chat: { id, title }, text }   text links the picture: ![prompt](/api/drawings/<id>)
 */
import { beginAnswer, ChatError, endAnswer } from '@/lib/chats';
import { guard, refuse } from '@/lib/guard';
import { draw, MediaError, MOST_PROMPT } from '@/lib/media';
import { drawingLine, keepDrawing, takeUse } from '@/lib/uses';
import { isMood } from '@/lib/vesper';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const { user, refusal } = await guard(request);
  if (!user) return refusal;
  const body = await request.json().catch(() => null) as { chatId?: unknown; prompt?: unknown; mood?: unknown } | null;
  const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
  if (!prompt) return refuse(400, 'Describe the picture');
  if (prompt.length > MOST_PROMPT) return refuse(400, `Keep it under ${MOST_PROMPT} characters`);
  const mood = isMood(body?.mood) ? body.mood : user.mood;
  const chatId = typeof body?.chatId === 'string' && body.chatId ? body.chatId : undefined;
  const full = await takeUse(user.id, 'draw');
  if (full) return refuse(429, full);

  let chat;
  try {
    ({ chat } = await beginAnswer(user.id, chatId, `🎨 Draw: ${prompt}`, mood));
  } catch (err) {
    if (err instanceof ChatError) return refuse(err.status, err.message);
    throw err;
  }
  let text = '';
  try {
    const made = await draw(prompt);
    text = drawingLine(prompt, await keepDrawing(user.id, chat.id, prompt, made));
    return Response.json({ chat: { id: chat.id, title: chat.title }, text });
  } catch (err) {
    const message = err instanceof MediaError ? err.message : "Vesper couldn't draw that. Try again.";
    if (!(err instanceof MediaError)) console.error('[vesper] draw:', (err as Error).message);
    return Response.json({ chat: { id: chat.id, title: chat.title }, error: message }, { status: err instanceof MediaError ? err.status : 500 });
  } finally {
    await endAnswer(chat.id, text, mood, !text).catch(err => console.error('[vesper] keeping the drawing:', err.message));
  }
}
