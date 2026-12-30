'use client';
import { useActionState } from 'react';
import { saveBriefingForm, type BriefingState } from '@/lib/actions';
import type { Briefing, BriefingChannel } from '@/lib/briefings';

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const CHANNELS: Array<{ value: BriefingChannel; label: string; note: string }> = [
  { value: 'telegram', label: 'Telegram', note: 'Free. Link Telegram first: message the Vesper bot and share your number.' },
  { value: 'whatsapp', label: 'WhatsApp', note: "Free, but WhatsApp only lets it through within 24 hours of your last message to Vesper there. Otherwise it's in your chats." },
  { value: 'sms', label: 'SMS', note: 'A short version, in two SMS at most.' },
  { value: 'web', label: 'Only in my chats', note: 'Nothing is sent: open Vesper to read it.' },
];

export function BriefingForm({ start, isNew, telegram }: { start: Briefing; isNew: boolean; telegram: boolean }) {
  const [state, action, pending] = useActionState<BriefingState, FormData>(saveBriefingForm, {});
  return (
    <form action={action} className="mt-8 space-y-6">
      <label className="block">
        <span className="font-semibold">Topics</span>
        <span className="block text-sm text-mist">One a line, up to five. For example: cocoa prices, Black Stars, Accra weather, tech news.</span>
        <textarea name="topics" rows={5} defaultValue={start.topics.join('\n')} maxLength={500}
          className="mt-2 w-full rounded-xl border border-line bg-dusk px-3 py-2 outline-none focus:border-star/60" />
      </label>

      <label className="block">
        <span className="font-semibold">When</span>
        <select name="hour" defaultValue={start.hour} className="mt-2 block rounded-xl border border-line bg-dusk px-3 py-2">
          {HOURS.map(h => <option key={h} value={h}>{String(h).padStart(2, '0')}:00 Ghana time (GMT)</option>)}
        </select>
      </label>

      <fieldset>
        <legend className="font-semibold">Where</legend>
        <div className="mt-2 space-y-2">
          {CHANNELS.map(c => {
            const off = c.value === 'telegram' && !telegram;
            return (
              <label key={c.value} className={`flex gap-3 rounded-xl border border-line bg-dusk/60 px-4 py-3 ${off ? 'opacity-50' : ''}`}>
                <input type="radio" name="channel" value={c.value} defaultChecked={start.channel === c.value} disabled={off} className="mt-1" />
                <span><span className="block">{c.label}</span><span className="block text-sm text-mist">{c.note}</span></span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <label className="flex items-center gap-3">
        <input type="checkbox" name="active" defaultChecked={start.active} />
        <span>Send my briefing every day</span>
      </label>

      <div className="flex flex-wrap gap-3">
        <button className="button" disabled={pending}>{pending ? 'Saving…' : isNew ? 'Start my briefing' : 'Save'}</button>
        <button className="button-quiet" name="try" value="now" disabled={pending}>Save and try it now</button>
      </div>
      {state.error && <p role="alert" className="text-bad">{state.error}</p>}
      {state.saved && !state.error && (
        <p role="status" className="text-mist">
          {state.tried ? 'Saved. Your briefing is on its way: it takes about a minute, and shows up in your chats too.' : 'Saved.'}
        </p>
      )}
    </form>
  );
}
