/**
 * Voice and drawing, through Kernova's model API on the agent server (`gateway.models` in
 * kernova.config.ts): it uses whichever of the app's providers can do each one, free ones included.
 *   transcribe  what was said, from a recording       (Groq or Cloudflare)
 *   speak       an answer read aloud                  (Groq's Orpheus or Gemini)
 *   draw        a picture from a description          (Cloudflare Workers AI)
 */
import { agentHeaders, agentUrl } from './ask';

export class MediaError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

const MOST_SPOKEN = 4000;
export const MOST_PROMPT = 1000;

const models = (path: string) => `${agentUrl()}/models/v1${path}`;

/** A refusal from the model API, in words for people (the details go to the log) */
async function refusal(res: Response, what: 'listen' | 'speak' | 'draw'): Promise<MediaError> {
  const data = await res.json().catch(() => ({})) as { error?: { message?: string } | string };
  const detail = typeof data.error === 'string' ? data.error : data.error?.message;
  console.error(`[vesper] ${what}: ${res.status} ${detail ?? ''}`.trim());
  if (res.status === 501) {
    const setUp = {
      listen: "Vesper can't listen here yet: it needs GROQ_API_KEY or Cloudflare Workers AI.",
      speak: "Vesper can't speak here yet: it needs Groq (with its voice terms accepted) or GEMINI_API_KEY.",
      draw: "Vesper can't draw here yet: it needs Cloudflare Workers AI (CLOUDFLARE_AI_API_TOKEN and CLOUDFLARE_ACCOUNT_ID).",
    }[what];
    return new MediaError(setUp, 501);
  }
  if (what === 'speak' && /terms acceptance|accept the terms/i.test(detail ?? '')) {
    return new MediaError("Vesper can't speak here yet: its owner needs to accept the voice model's terms in the Groq console.", 501);
  }
  if (res.status === 429) return new MediaError('Vesper is very busy right now. Try again in a minute.', 429);
  if (res.status === 400 && what === 'draw' && /safety|nsfw|blocked|flagged/i.test(detail ?? '')) {
    return new MediaError("Vesper won't draw that one. Try describing something else.", 400);
  }
  return new MediaError({ listen: "Vesper couldn't make out that recording. Try again.", speak: "Vesper couldn't read that aloud. Try again.", draw: "Vesper couldn't draw that. Try again." }[what], 502);
}

const call = (path: string, init: RequestInit, ms: number) =>
  fetch(models(path), { ...init, headers: { ...agentHeaders(), ...init.headers }, signal: AbortSignal.timeout(ms) })
    .catch(err => {
      console.error('[vesper] model API:', (err as Error).message);
      throw new MediaError("Vesper can't do that right now: its agent server isn't answering.", 503);
    });

/** What was said in a recording */
export async function transcribe(audio: Blob, name: string): Promise<string> {
  const form = new FormData();
  form.set('file', audio, name);
  form.set('response_format', 'json');
  const res = await call('/audio/transcriptions', { method: 'POST', body: form }, 60_000);
  if (!res.ok) throw await refusal(res, 'listen');
  const data = await res.json() as { text?: string };
  return (data.text ?? '').trim();
}

/** The text read aloud: the audio and its type */
export async function speak(text: string): Promise<{ audio: ArrayBuffer; type: string }> {
  const input = speakable(text);
  if (!input) throw new MediaError('There is nothing to read aloud.', 400);
  const voice = process.env.VESPER_VOICE?.trim();
  const res = await call('/audio/speech', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ input, ...(voice && { voice }) }),
  }, 90_000);
  if (!res.ok) throw await refusal(res, 'speak');
  return { audio: await res.arrayBuffer(), type: res.headers.get('content-type') || 'audio/wav' };
}

/** A picture from a description: base64, and its type */
export async function draw(prompt: string): Promise<{ image: string; type: string }> {
  const res = await call('/images/generations', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ prompt: prompt.slice(0, MOST_PROMPT), n: 1, response_format: 'b64_json' }),
  }, 120_000);
  if (!res.ok) throw await refusal(res, 'draw');
  const data = await res.json() as { data?: Array<{ b64_json?: string; mime_type?: string }> };
  const made = data.data?.[0];
  if (!made?.b64_json) throw new MediaError("Vesper couldn't draw that. Try again.", 502);
  const type = /^image\/(png|jpeg|webp)$/.test(made.mime_type ?? '') ? made.mime_type! : 'image/png';
  return { image: made.b64_json, type };
}

/**
 * An answer as it should sound: no sources list, code, Markdown marks, citation numbers or web
 * addresses. Long answers stop at a sentence near the limit.
 */
export function speakable(text: string): string {
  let out = text.replace(/\r\n/g, '\n');
  const sources = out.lastIndexOf('**Sources**');
  if (sources >= 0) out = out.slice(0, sources);
  out = out
    .replace(/^```[\s\S]*?(^```\s*$|$(?![\s\S]))/gm, ' (There is a code block here.) ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]\n]+)\]\((?:https?:\/\/|\/)[^\s)]+\)/g, '$1')
    .replace(/(?:[\[【]\d{1,2}[\]】])+/g, '')
    .replace(/https?:\/\/[^\s<>()]*[^\s<>().,;:!?'"]/g, '')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/(?<!\w)[*_]([^*_\n]+)[*_](?!\w)/g, '$1')
    .replace(/^\s*#{1,4}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/ +([,.;:!?])/g, '$1')
    .replace(/^ +| +$/gm, '')
    .replace(/\n{2,}/g, '\n')
    .trim();
  if (out.length <= MOST_SPOKEN) return out;
  const cut = out.slice(0, MOST_SPOKEN);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '), cut.lastIndexOf('\n'));
  return (end > MOST_SPOKEN / 2 ? cut.slice(0, end + 1) : cut).trim();
}
