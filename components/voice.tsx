'use client';
/**
 * Talking to Vesper: 🎤 records a question and writes what was said in the box, and 🔊 reads an
 * answer aloud. Both go through Vesper's server (app/api/voice), never straight to a provider.
 */
import { useEffect, useRef, useState } from 'react';

const MOST_SECONDS = 120;

/** The recording type this browser can make, in the order transcription handles best */
function recordingType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  return ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find(t => MediaRecorder.isTypeSupported(t));
}

async function refusalOf(res: Response, fallback: string): Promise<Error> {
  const data = await res.json().catch(() => ({})) as { error?: string };
  if (res.status === 401) location.href = '/login';
  return Object.assign(new Error(data.error || fallback), { status: res.status });
}

/** 🎤: press to talk, press again to stop. What was said goes to onText */
export function MicButton({ disabled, onText, onError }: { disabled?: boolean; onText: (text: string) => void; onError: (message: string) => void }) {
  const [state, setState] = useState<'idle' | 'recording' | 'reading'>('idle');
  const [seconds, setSeconds] = useState(0);
  const [hidden, setHidden] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || !recordingType()) setHidden(true);
    return () => { if (timer.current) clearInterval(timer.current); recorder.current?.stream.getTracks().forEach(t => t.stop()); };
  }, []);

  async function send(audio: Blob) {
    setState('reading');
    try {
      const form = new FormData();
      form.set('audio', audio, 'recording');
      const res = await fetch('/api/voice/listen', { method: 'POST', body: form });
      if (!res.ok) {
        const err = await refusalOf(res, "Vesper couldn't make out that recording. Try again.");
        if ((err as { status?: number }).status === 501) setHidden(true);
        throw err;
      }
      const { text } = await res.json() as { text: string };
      if (text) onText(text);
      else onError("Vesper didn't hear anything. Try again, a little closer.");
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setState('idle');
    }
  }

  async function start() {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      onError('Vesper needs your microphone for that. Allow it in your browser, then try again.');
      return;
    }
    const type = recordingType();
    const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    const parts: Blob[] = [];
    rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
    rec.onstop = () => {
      stream.getTracks().forEach(t => t.stop());
      if (timer.current) clearInterval(timer.current);
      recorder.current = null;
      const audio = new Blob(parts, { type: rec.mimeType || type || 'audio/webm' });
      if (audio.size) void send(audio);
      else setState('idle');
    };
    recorder.current = rec;
    rec.start();
    setSeconds(0);
    setState('recording');
    const began = Date.now();
    timer.current = setInterval(() => {
      const s = Math.floor((Date.now() - began) / 1000);
      setSeconds(s);
      if (s >= MOST_SECONDS) rec.stop();
    }, 250);
  }

  if (hidden) return null;
  if (state === 'recording') {
    return (
      <button type="button" className="button-quiet flex items-center gap-2 text-bad" onClick={() => recorder.current?.stop()} aria-label="Stop recording">
        <span className="size-2 animate-pulse rounded-full bg-bad" />{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
      </button>
    );
  }
  return (
    <button type="button" className="button-quiet" onClick={start} disabled={disabled || state === 'reading'}
      aria-label={state === 'reading' ? 'Listening to your recording' : 'Ask by voice'} title="Ask by voice">
      {state === 'reading' ? <span className="twinkle">✦</span> : '🎤'}
    </button>
  );
}

// One answer plays at a time, wherever its button is
let playing: { audio: HTMLAudioElement; stop: () => void } | null = null;

/** 🔊 under an answer: reads it aloud, or stops */
export function ReadAloud({ text, onError }: { text: string; onError: (message: string) => void }) {
  const [state, setState] = useState<'idle' | 'loading' | 'playing'>('idle');
  const [hidden, setHidden] = useState(false);
  const mine = useRef<{ audio: HTMLAudioElement; stop: () => void } | null>(null);

  useEffect(() => () => mine.current?.stop(), []);

  async function play() {
    playing?.stop();
    setState('loading');
    try {
      const res = await fetch('/api/voice/speak', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
      if (!res.ok) {
        const err = await refusalOf(res, "Vesper couldn't read that aloud. Try again.");
        if ((err as { status?: number }).status === 501) setHidden(true);
        throw err;
      }
      const url = URL.createObjectURL(await res.blob());
      const audio = new Audio(url);
      const stop = () => {
        audio.pause();
        URL.revokeObjectURL(url);
        if (playing === mine.current) playing = null;
        mine.current = null;
        setState('idle');
      };
      audio.onended = stop;
      audio.onerror = () => { stop(); onError("This browser can't play Vesper's voice."); };
      mine.current = playing = { audio, stop };
      await audio.play();
      setState('playing');
    } catch (err) {
      mine.current?.stop();
      setState('idle');
      if ((err as Error).name !== 'NotAllowedError') onError((err as Error).message);
    }
  }

  if (hidden) return null;
  return (
    <button type="button" onClick={() => (state === 'playing' ? mine.current?.stop() : play())} disabled={state === 'loading'}
      className="mt-1 rounded-md px-1.5 py-0.5 text-xs text-mist hover:bg-haze hover:text-text" aria-label={state === 'playing' ? 'Stop reading' : 'Read aloud'}>
      {state === 'loading' ? '✦ Getting ready…' : state === 'playing' ? '■ Stop' : '🔊 Read aloud'}
    </button>
  );
}
