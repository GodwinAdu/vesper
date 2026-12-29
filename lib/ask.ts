/**
 * Asks the Vesper agent (agents/vesper.agent.ts) through Kernova's agent server, as a stream: pieces
 * of the answer, and what it's doing meanwhile. The conversation is kept by the web app, so Kernova
 * keeps none (store: false); what Vesper remembers is kept by Kernova, for this user alone.
 */
import type { ChatLine, Mood } from './vesper';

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

export async function* askVesper(input: { userId: string; question: string; history: ChatLine[]; mood: Mood; signal: AbortSignal }): AsyncGenerator<AgentEvent> {
  const res = await fetch(`${agentUrl()}/agents/vesper/stream`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...agentHeaders() },
    body: JSON.stringify({
      input: input.question,
      user: { id: input.userId },
      context: { history: input.history, mood: input.mood },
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
