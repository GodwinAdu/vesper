/**
 * Asks the Vesper agent (agents/vesper.agent.ts) through Kernova's agent server, as a stream: pieces
 * of the answer, and what it's doing meanwhile. The conversation is kept by the web app, so Kernova
 * keeps none (store: false); what Vesper remembers is kept by Kernova, for this user alone.
 */
import type { Channel, ChatLine, Mood } from './vesper';

export type AgentEvent = { kind: 'text'; text: string } | { kind: 'status'; text: string } | { kind: 'error'; message: string };

export const agentUrl = () => process.env.KERNOVA_URL || 'http://localhost:4555';
export const agentHeaders = (): Record<string, string> =>
  process.env.KERNOVA_API_KEY ? { authorization: `Bearer ${process.env.KERNOVA_API_KEY}` } : {};

/** The events in one `data:` line of the agent's stream (none for pings, [DONE] and unknown ones) */
export function readEvent(line: string): AgentEvent[] {
  if (!line.startsWith('data:')) return [];
  const payload = line.slice(5).trim();
  if (!payload || payload === '[DONE]') return [];
  let event: Record<string, any>;
  try { event = JSON.parse(payload); } catch { return []; }
  const out: AgentEvent[] = [];
  if (typeof event.error === 'string') out.push({ kind: 'error', message: event.error });
  if (typeof event.status === 'string' && event.status) out.push({ kind: 'status', text: event.status });
  const piece = event.choices?.[0]?.delta?.content;
  if (typeof piece === 'string' && piece) out.push({ kind: 'text', text: piece });
  return out;
}

/** Splits a stream of bytes into its lines, as they come */
async function* lines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let rest = '';
  for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
    rest += decoder.decode(chunk, { stream: true });
    let at: number;
    while ((at = rest.indexOf('\n')) >= 0) {
      yield rest.slice(0, at).replace(/\r$/, '');
      rest = rest.slice(at + 1);
    }
  }
  rest += decoder.decode();
  if (rest) yield rest;
}

/** Keys of the free providers with vision models (Kernova's free list): without one, Vesper can't see */
const VISION_KEYS = ['GEMINI_API_KEY', 'OPENROUTER_API_KEY', 'ZAI_API_KEY', 'CLOUDFLARE_AI_API_TOKEN', 'CEREBRAS_API_KEY'];
export const canSee = () => Boolean(process.env.VESPER_VISION_MODELS) || VISION_KEYS.some(k => process.env[k]);

/** What a picture shows, from the `look` agent (agents/look.agent.ts) */
export async function lookAt(input: { userId: string; image: string; question: string; signal: AbortSignal }): Promise<string> {
  const res = await fetch(`${agentUrl()}/agents/look`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...agentHeaders() },
    body: JSON.stringify({ input: input.question || 'What is this?', user: { id: input.userId }, context: { image: input.image }, store: false }),
    signal: input.signal,
  });
  const data = await res.json().catch(() => ({})) as { content?: string; status?: string; error?: string };
  if (!res.ok || data.status === 'failed' || !data.content?.trim()) throw new Error(data.error || data.content || `The look agent answered ${res.status}`);
  return data.content.trim();
}

export interface Ask {
  userId: string; question: string; history: ChatLine[]; mood: Mood; signal: AbortSignal;
  /** research: the Research agent's report instead of an answer */
  kind?: 'answer' | 'research';
  /** What a picture sent with the question shows */
  picture?: string;
  channel?: Channel;
}

export async function* askVesper(input: Ask): AsyncGenerator<AgentEvent> {
  const agent = input.kind === 'research' ? 'research' : 'vesper';
  const res = await fetch(`${agentUrl()}/agents/${agent}/stream`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...agentHeaders() },
    body: JSON.stringify({
      input: input.question,
      user: { id: input.userId },
      context: { history: input.history, mood: input.mood, ...(input.picture && { picture: input.picture }), ...(input.channel && { channel: input.channel }) },
      store: false,
    }),
    signal: input.signal,
  });
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({})) as { error?: string };
    throw new Error(data.error || `The agent server answered ${res.status}`);
  }
  for await (const line of lines(res.body)) yield* readEvent(line);
}
