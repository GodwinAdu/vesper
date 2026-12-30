import Link from 'next/link';
import { BriefingForm } from '@/components/briefing-form';
import { getBriefing, telegramIdOf } from '@/lib/briefings';
import { requireUser } from '@/lib/session';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Your daily briefing · Vesper' };

export default async function BriefingPage() {
  const user = await requireUser();
  const [briefing, telegram] = await Promise.all([getBriefing(user.id), telegramIdOf(user.id)]);
  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <Link href="/" className="text-sm text-mist underline underline-offset-4">← Back to chats</Link>
      <h1 className="mt-4 text-2xl font-semibold">Your daily briefing</h1>
      <p className="mt-2 text-mist">Each morning, Vesper looks up what's new on your topics and sends you a short briefing with sources. It's also kept in your chats.</p>
      <BriefingForm
        start={briefing ?? { topics: [], hour: 7, channel: telegram ? 'telegram' : 'web', active: true, lastSentOn: null }}
        isNew={!briefing}
        telegram={Boolean(telegram)}
      />
    </main>
  );
}
