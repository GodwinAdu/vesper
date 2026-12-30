'use client';
/**
 * A code block, with Run for JavaScript. The code runs in the reader's own browser, never on
 * Vesper's server, and walled off there:
 * - in an iframe with `sandbox="allow-scripts"` and no allow-same-origin: its origin is opaque, so
 *   it can't reach this page, its cookies or its storage;
 * - with a policy that allows no network at all (`default-src 'none'`): no fetch, no images, no forms;
 * - in a worker inside that iframe, so a loop that never ends can't freeze the chat;
 * - for 5 seconds at most: then the iframe is removed, and the worker with it.
 * What it prints (console.log and friends) and its last value come back by postMessage.
 */
import { useEffect, useRef, useState } from 'react';

const RUNNABLE = new Set(['js', 'javascript', 'mjs']);
const MOST_MS = 5000;
const MOST_LINES = 200;

export const runnable = (lang: string) => RUNNABLE.has(lang.toLowerCase());

/** The sandbox page: makes the worker, passes its messages up, and nothing else */
export function sandboxPage(code: string, run: string): string {
  const worker = `
    const out = (kind, args) => postMessage({ kind, text: args.map(a => {
      if (typeof a === 'string') return a;
      try { return JSON.stringify(a, null, 2) ?? String(a); } catch { return String(a); }
    }).join(' ') });
    for (const kind of ['log', 'info', 'warn', 'error', 'debug']) console[kind] = (...args) => out(kind, args);
    self.fetch = undefined; self.XMLHttpRequest = undefined; self.WebSocket = undefined; self.importScripts = undefined;
    (async () => {
      try {
        const value = await (0, eval)(${JSON.stringify(code)});
        if (value !== undefined) out('value', [value]);
        postMessage({ kind: 'done' });
      } catch (err) {
        postMessage({ kind: 'error', text: String(err && err.stack ? err.stack.split('\\n')[0] : err) });
        postMessage({ kind: 'done' });
      }
    })();`;
  const page = `
    const id = ${JSON.stringify(run)};
    const w = new Worker(URL.createObjectURL(new Blob([${JSON.stringify(worker)}], { type: 'text/javascript' })));
    w.onmessage = e => parent.postMessage({ id, ...e.data }, '*');
    w.onerror = e => { parent.postMessage({ id, kind: 'error', text: e.message }, '*'); parent.postMessage({ id, kind: 'done' }, '*'); };`;
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:"><script>${page.replace(/<\//g, '<\\/')}</script>`;
}

interface Printed { kind: string; text: string }

export function CodeBlock({ code, lang, closed }: { code: string; lang: string; closed: boolean }) {
  const [running, setRunning] = useState(false);
  const [printed, setPrinted] = useState<Printed[] | null>(null);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runId = useRef('');

  const stop = (note?: Printed) => {
    frame.current?.remove();
    frame.current = null;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setRunning(false);
    if (note) setPrinted(p => [...(p ?? []), note]);
  };

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      // Only our own sandbox: an opaque origin ("null"), from the iframe we made, for this run
      if (!frame.current || e.source !== frame.current.contentWindow || e.data?.id !== runId.current) return;
      const { kind, text } = e.data as { kind: string; text?: string };
      if (kind === 'done') { stop(); return; }
      setPrinted(p => {
        const next = [...(p ?? []), { kind, text: String(text ?? '').slice(0, 4000) }];
        return next.length > MOST_LINES ? [...next.slice(0, MOST_LINES), { kind: 'warn', text: '… more output left out' }] : next;
      });
    };
    window.addEventListener('message', onMessage);
    return () => { window.removeEventListener('message', onMessage); stop(); };
  }, []);

  function run() {
    stop();
    setPrinted([]);
    setRunning(true);
    runId.current = `r${Date.now()}${Math.random().toString(36).slice(2)}`;
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.display = 'none';
    iframe.srcdoc = sandboxPage(code, runId.current);
    frame.current = iframe;
    document.body.appendChild(iframe);
    timer.current = setTimeout(() => stop({ kind: 'error', text: `Stopped after ${MOST_MS / 1000} seconds.` }), MOST_MS);
  }

  return (
    <div className="my-3 overflow-hidden rounded-lg border border-line/60 bg-black/40">
      {(lang || (closed && runnable(lang))) && (
        <div className="flex items-center justify-between border-b border-line/60 px-3 py-1.5 text-xs text-mist">
          <span>{lang}</span>
          {closed && runnable(lang) && (
            running
              ? <button type="button" onClick={() => stop({ kind: 'warn', text: 'Stopped.' })} className="rounded px-2 py-0.5 hover:text-bad">■ Stop</button>
              : <button type="button" onClick={run} className="rounded px-2 py-0.5 text-star hover:bg-star/10" title="Runs in your browser, walled off: no network, 5 seconds at most">▶ Run</button>
          )}
        </div>
      )}
      <pre className="overflow-x-auto p-3 text-sm leading-relaxed"><code>{code}</code></pre>
      {printed && (
        <div className="border-t border-line/60 bg-night/60 px-3 py-2 font-mono text-xs" aria-live="polite">
          {printed.length === 0 && running && <p className="text-mist">Running…</p>}
          {printed.length === 0 && !running && <p className="text-mist">(nothing printed)</p>}
          {printed.map((p, i) => (
            <pre key={i} className={`whitespace-pre-wrap ${p.kind === 'error' ? 'text-bad' : p.kind === 'warn' ? 'text-star' : p.kind === 'value' ? 'text-mist' : 'text-text'}`}>
              {p.kind === 'value' ? `← ${p.text}` : p.text}
            </pre>
          ))}
        </div>
      )}
    </div>
  );
}
