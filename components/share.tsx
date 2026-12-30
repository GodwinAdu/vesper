'use client';
/** "Share" in the chat's header: a link to the chat as it is now, for anyone, and a way to stop it */
import { useEffect, useRef, useState } from 'react';

export function ShareButton({ chatId, disabled }: { chatId: string; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [path, setPath] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'working' | 'copied'>('idle');
  const [error, setError] = useState('');
  const panel = useRef<HTMLDivElement>(null);

  // Another chat: start again
  useEffect(() => { setOpen(false); setPath(null); setError(''); }, [chatId]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !panel.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);

  async function call(method: 'POST' | 'DELETE') {
    setState('working');
    setError('');
    try {
      const res = await fetch(`/api/chats/${chatId}/share`, { method });
      if (res.status === 401) location.href = '/login';
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error || 'That didn\'t work. Try again.');
      setPath(method === 'POST' ? ((await res.json()) as { path: string }).path : null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setState('idle');
    }
  }

  async function show() {
    setOpen(o => !o);
    if (open) return;
    const res = await fetch(`/api/chats/${chatId}/share`, { cache: 'no-store' }).catch(() => null);
    if (res?.ok) setPath(((await res.json()) as { path: string | null }).path);
  }

  const url = path ? `${location.origin}${path}` : '';
  async function copy() {
    try { await navigator.clipboard.writeText(url); setState('copied'); setTimeout(() => setState('idle'), 1500); } catch { /* the field can be copied by hand */ }
  }

  return (
    <div className="relative" ref={panel}>
      <button className="button-quiet text-sm" onClick={show} disabled={disabled} aria-expanded={open}>↗ Share</button>
      {open && (
        <div className="absolute right-0 z-30 mt-2 w-80 rounded-xl border border-line bg-dusk p-4 text-sm shadow-xl" role="dialog" aria-label="Share this chat">
          {path ? (
            <>
              <p className="font-semibold">Anyone with this link can read this chat</p>
              <div className="mt-3 flex gap-2">
                <input readOnly value={url} onFocus={e => e.target.select()} aria-label="The link" className="min-w-0 flex-1 rounded-lg border border-line bg-night px-2 py-1.5 text-xs" />
                <button className="button" onClick={copy}>{state === 'copied' ? 'Copied' : 'Copy'}</button>
              </div>
              <p className="mt-3 text-mist">It shows the chat up to when you shared it. <button className="underline hover:text-text" onClick={() => call('POST')} disabled={state === 'working'}>Update it</button> to add newer messages.</p>
              <button className="mt-3 text-bad underline" onClick={() => call('DELETE')} disabled={state === 'working'}>Stop sharing</button>
            </>
          ) : (
            <>
              <p className="font-semibold">Share this chat</p>
              <p className="mt-2 text-mist">Anyone with the link can read it as it is now, pictures included, without signing in. What Vesper remembers about you isn't shared.</p>
              <button className="button mt-3" onClick={() => call('POST')} disabled={state === 'working'}>{state === 'working' ? 'Making the link…' : 'Make a link'}</button>
            </>
          )}
          {error && <p role="alert" className="mt-2 text-bad">{error}</p>}
        </div>
      )}
    </div>
  );
}
