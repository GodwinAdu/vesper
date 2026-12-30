'use client';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { chooseMood, signOut } from '@/lib/actions';
import { DRAWING_LINE, Markdown } from './markdown';
import { Star } from './star';
import { MicButton, ReadAloud } from './voice';

type Mood = 'fun' | 'straight';
interface Chat { id: string; title: string; updated_at: string }
interface Line { id: string; role: 'user' | 'assistant'; text: string; failed?: boolean }

const SUGGESTIONS = [
  "What's the biggest news in Ghana today?",
  'Explain inflation like I am twelve',
  'Who won the most recent Champions League final?',
  'Plan a cheap weekend in Cape Coast',
];

/** The answer's stream: one JSON object per line (app/api/chat/route.ts) */
async function* events(body: ReadableStream<Uint8Array>): AsyncGenerator<Record<string, any>> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    rest += decoder.decode(value, { stream: true });
    let at: number;
    while ((at = rest.indexOf('\n')) >= 0) {
      const line = rest.slice(0, at).trim();
      rest = rest.slice(at + 1);
      if (line) try { yield JSON.parse(line); } catch { /* a broken line */ }
    }
  }
}

export function ChatApp({ phone, startMood, startChats }: { phone: string; startMood: Mood; startChats: Chat[] }) {
  const [chats, setChats] = useState(startChats);
  const [chatId, setChatId] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [mood, setMood] = useState<Mood>(startMood);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [menu, setMenu] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [draws, setDraws] = useState(true);
  const stop = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { bottom.current?.scrollIntoView({ block: 'end' }); }, [lines, status]);

  const refreshChats = useCallback(async () => {
    const res = await fetch('/api/chats', { cache: 'no-store' });
    if (res.ok) setChats((await res.json()).chats);
  }, []);

  const open = useCallback(async (id: string | null) => {
    if (busy) return;
    setMenu(false);
    setError('');
    setChatId(id);
    history.replaceState(null, '', id ? `/?c=${id}` : '/');
    if (!id) { setLines([]); input.current?.focus(); return; }
    const res = await fetch(`/api/chats/${id}`, { cache: 'no-store' });
    if (!res.ok) { setLines([]); setChatId(null); setError('That chat is gone.'); return; }
    const data = await res.json() as { messages: Array<{ id: string; role: 'user' | 'assistant'; text: string; failed: number }> };
    setLines(data.messages.map(m => ({ id: m.id, role: m.role, text: m.text, failed: Boolean(m.failed) })));
  }, [busy]);

  // A chat in the address (?c=…) opens when the page does
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('c');
    if (id) void open(id);
    // Only once, at the start
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** A picture from a description, kept in the chat like an answer (app/api/draw) */
  async function drawPicture(prompt: string) {
    setDraft('');
    setError('');
    setBusy(true);
    setStatus('Drawing');
    const answerId = `a${Date.now()}`;
    setLines(l => [...l, { id: `q${Date.now()}`, role: 'user', text: `🎨 Draw: ${prompt}` }, { id: answerId, role: 'assistant', text: '' }]);
    try {
      const res = await fetch('/api/draw', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chatId, prompt, mood }),
      });
      const data = await res.json().catch(() => ({})) as { chat?: { id: string }; text?: string; error?: string };
      if (res.status === 401) location.href = '/login';
      if (data.chat) {
        setChatId(data.chat.id);
        history.replaceState(null, '', `/?c=${data.chat.id}`);
      }
      if (res.status === 501) { setDrawing(false); setDraws(false); }
      if (!res.ok || !data.text) throw new Error(data.error || "Vesper couldn't draw that. Try again.");
      setLines(l => l.map(line => (line.id === answerId ? { ...line, text: data.text! } : line)));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLines(l => l.filter(line => line.id !== answerId || line.text));
      setBusy(false);
      setStatus('');
      void refreshChats();
      input.current?.focus();
    }
  }

  async function ask(question: string) {
    const text = question.trim();
    if (!text || busy) return;
    const draw = text.match(/^\/draw\s+([\s\S]+)/i);
    if (drawing || draw) return drawPicture(draw ? draw[1].trim() : text);
    setDraft('');
    setError('');
    setBusy(true);
    setStatus('Thinking');
    const answerId = `a${Date.now()}`;
    setLines(l => [...l, { id: `q${Date.now()}`, role: 'user', text }, { id: answerId, role: 'assistant', text: '' }]);
    const write = (change: (line: Line) => Line) => setLines(l => l.map(line => (line.id === answerId ? change(line) : line)));
    const controller = new AbortController();
    stop.current = controller;
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chatId, text, mood }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({})) as { error?: string };
        if (res.status === 401) location.href = '/login';
        throw new Error(data.error || 'Vesper could not answer. Try again.');
      }
      for await (const event of events(res.body)) {
        if (event.type === 'chat') {
          setChatId(event.id);
          history.replaceState(null, '', `/?c=${event.id}`);
        } else if (event.type === 'status') setStatus(event.text);
        else if (event.type === 'text') { setStatus(''); write(line => ({ ...line, text: line.text + event.text })); }
        else if (event.type === 'error') setError(event.message);
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') setError((err as Error).message);
    } finally {
      setLines(l => l.filter(line => line.id !== answerId || line.text));
      setBusy(false);
      setStatus('');
      stop.current = null;
      void refreshChats();
      input.current?.focus();
    }
  }

  async function remove(id: string) {
    if (!confirm('Delete this chat?')) return;
    const res = await fetch(`/api/chats/${id}`, { method: 'DELETE' });
    if (res.ok || res.status === 404) {
      setChats(c => c.filter(chat => chat.id !== id));
      if (id === chatId) void open(null);
    }
  }

  function switchMood(next: Mood) {
    setMood(next);
    void chooseMood(next);
  }

  const submit = (e: FormEvent) => { e.preventDefault(); void ask(draft); };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(draft); }
  };

  return (
    <div className="flex h-dvh">
      {/* The chats */}
      <aside className={`${menu ? 'fixed inset-0 z-20 flex' : 'hidden'} w-full flex-col border-r border-line bg-night/95 backdrop-blur md:static md:flex md:w-72`}>
        <div className="flex items-center justify-between gap-2 p-4">
          <span className="flex items-center gap-2 text-star"><Star /><span className="font-semibold text-text">Vesper</span></span>
          <button className="text-mist md:hidden" onClick={() => setMenu(false)} aria-label="Close">✕</button>
        </div>
        <div className="px-3">
          <button className="button-quiet w-full" onClick={() => open(null)} disabled={busy}>＋ New chat</button>
        </div>
        <nav className="mt-3 flex-1 space-y-0.5 overflow-y-auto px-3" aria-label="Chats">
          {chats.length === 0 && <p className="px-2 py-4 text-sm text-mist">Your chats show up here.</p>}
          {chats.map(chat => (
            <div key={chat.id} className={`group flex items-center rounded-lg ${chat.id === chatId ? 'bg-haze' : 'hover:bg-haze/60'}`}>
              <button className="min-w-0 flex-1 truncate px-3 py-2 text-left text-sm" onClick={() => open(chat.id)} disabled={busy} title={chat.title}>{chat.title || 'A chat'}</button>
              <button className="px-2 text-mist opacity-60 hover:text-bad group-hover:opacity-100" onClick={() => remove(chat.id)} aria-label={`Delete ${chat.title}`}>🗑</button>
            </div>
          ))}
        </nav>
        <div className="space-y-1 border-t border-line p-3 text-sm">
          <Link href="/memory" className="block rounded-lg px-3 py-2 hover:bg-haze">What Vesper remembers</Link>
          <form action={signOut}>
            <button className="w-full rounded-lg px-3 py-2 text-left text-mist hover:bg-haze">Sign out <span className="text-xs">({phone})</span></button>
          </form>
        </div>
      </aside>

      {/* The conversation */}
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-line/60 px-4 py-3">
          <button className="text-mist md:hidden" onClick={() => setMenu(true)} aria-label="Chats">☰</button>
          <div className="ml-auto flex rounded-xl border border-line p-1 text-sm" role="radiogroup" aria-label="Mood">
            {(['fun', 'straight'] as const).map(m => (
              <button key={m} role="radio" aria-checked={mood === m} onClick={() => switchMood(m)}
                className={`rounded-lg px-3 py-1.5 capitalize ${mood === m ? 'bg-star font-semibold text-night' : 'text-mist hover:text-text'}`}>
                {m === 'fun' ? '✦ Fun' : 'Straight'}
              </button>
            ))}
          </div>
        </header>

        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto max-w-3xl px-4 py-6">
            {lines.length === 0 && (
              <div className="mt-[12vh] text-center">
                <Star className="mx-auto size-12 text-star twinkle" />
                <h1 className="mt-4 text-3xl font-semibold">What's on your mind?</h1>
                <p className="mt-2 text-mist">I read the web as we talk, and show you where I read it.</p>
                <div className="mt-8 grid gap-2 sm:grid-cols-2">
                  {SUGGESTIONS.map(s => (
                    <button key={s} onClick={() => ask(s)} className="rounded-xl border border-line bg-dusk/60 px-4 py-3 text-left text-sm hover:border-star/50 hover:bg-haze">{s}</button>
                  ))}
                </div>
              </div>
            )}
            <ol className="space-y-6">
              {lines.map(line => (
                <li key={line.id} className={line.role === 'user' ? 'flex justify-end' : 'flex gap-3'}>
                  {line.role === 'user'
                    ? <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-haze px-4 py-2.5">{line.text}</p>
                    : (
                      <>
                        <Star className="mt-1 size-5 shrink-0 text-star" />
                        <div className="min-w-0 flex-1 leading-relaxed">
                          {line.text ? <Markdown text={line.text} /> : null}
                          {line.text && !(busy && line === lines[lines.length - 1]) && !DRAWING_LINE.test(line.text.trim()) && (
                            <ReadAloud text={line.text} onError={setError} />
                          )}
                          {line.failed && <p className="text-sm text-bad">This answer didn't finish.</p>}
                        </div>
                      </>
                    )}
                </li>
              ))}
            </ol>
            {busy && status && (
              <p className="mt-3 flex items-center gap-2 pl-8 text-sm text-mist" aria-live="polite"><span className="twinkle text-star">✦</span>{status}…</p>
            )}
            {error && <p role="alert" className="mt-4 rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-sm text-bad">{error}</p>}
            <div ref={bottom} />
          </div>
        </div>

        <form onSubmit={submit} className="mx-auto w-full max-w-3xl px-4 pb-4">
          <div className="flex items-end gap-2 rounded-2xl border border-line bg-dusk p-2 focus-within:border-star/60">
            <textarea ref={input} value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={onKey} rows={1} maxLength={4000}
              placeholder={drawing ? 'Describe a picture' : 'Ask anything'} aria-label={drawing ? 'The picture to draw' : 'Your question'}
              className="max-h-48 min-h-11 flex-1 resize-none bg-transparent px-3 py-2.5 outline-none placeholder:text-mist/60" style={{ fieldSizing: 'content' } as React.CSSProperties} autoFocus />
            {draws && (
              <button type="button" onClick={() => setDrawing(d => !d)} aria-pressed={drawing} title="Draw a picture" aria-label="Draw a picture"
                className={`button-quiet ${drawing ? 'border-star/60 text-star' : ''}`}>🎨</button>
            )}
            <MicButton disabled={busy} onError={setError}
              onText={text => { setDraft(d => (d.trim() ? `${d.trimEnd()} ${text}` : text)); input.current?.focus(); }} />
            {busy
              ? <button type="button" className="button-quiet" onClick={() => stop.current?.abort()}>■ Stop</button>
              : <button className="button" disabled={!draft.trim()} aria-label={drawing ? 'Draw' : 'Send'}>{drawing ? 'Draw' : 'Send'}</button>}
          </div>
          <p className="mt-2 text-center text-xs text-mist/70">Vesper can be wrong. Check the sources for anything important.</p>
        </form>
      </main>
    </div>
  );
}
