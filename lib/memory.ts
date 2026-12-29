/**
 * What Vesper remembers about a person: Kernova's memory, kept per user (memory.shared is false in
 * kernova.config.ts). People can read all of it and delete any of it (app/memory).
 */
import { agentHeaders, agentUrl } from './ask';

export interface Memory { id: string; content: string; createdAt: string }

export async function memoriesOf(userId: string): Promise<Memory[]> {
  const url = new URL('/memory/search', agentUrl());
  url.searchParams.set('user', userId);
  url.searchParams.set('q', '');
  url.searchParams.set('limit', '200');
  const res = await fetch(url, { headers: agentHeaders(), cache: 'no-store', signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`The agent server answered ${res.status}`);
  const data = await res.json() as { entries?: Array<Record<string, any>> };
  return (data.entries ?? [])
    .map(e => ({ id: String(e.id ?? e.entry?.id ?? ''), content: String(e.content ?? e.entry?.content ?? ''), createdAt: String(e.createdAt ?? e.entry?.createdAt ?? '') }))
    .filter(m => m.id && m.content);
}

/** Deletes one memory, only when it's this person's own. @returns false when it isn't theirs or is gone */
export async function forget(userId: string, memoryId: string): Promise<boolean> {
  // The agent server deletes by id alone: check whose it is first
  if (!(await memoriesOf(userId)).some(m => m.id === memoryId)) return false;
  const res = await fetch(new URL(`/memory/${encodeURIComponent(memoryId)}`, agentUrl()), { method: 'DELETE', headers: agentHeaders(), signal: AbortSignal.timeout(10_000) });
  return res.ok;
}
