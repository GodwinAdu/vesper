/** /s/<token>: a chat someone shared, for anyone with the link. Read only, and kept out of search engines */
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Markdown } from '@/components/markdown';
import { Star } from '@/components/star';
import { sharedChat } from '@/lib/shares';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ token: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const chat = await sharedChat((await params).token);
  return {
    title: chat ? `${chat.title || 'A chat'} · Vesper` : 'Vesper',
    description: 'A chat with Vesper, shared by link.',
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
  };
}

export default async function SharedChatPage({ params }: Props) {
  const { token } = await params;
  const chat = await sharedChat(token);
  if (!chat) notFound();
  const day = new Date(chat.sharedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <header className="flex items-center justify-between gap-3 border-b border-line/60 pb-4">
        <Link href="/" className="flex items-center gap-2 text-star"><Star /><span className="font-semibold text-text">Vesper</span></Link>
        <Link href="/" className="button">Ask Vesper yourself</Link>
      </header>
      <h1 className="mt-6 text-2xl font-semibold">{chat.title || 'A chat'}</h1>
      <p className="mt-1 text-sm text-mist">Shared on {day}. Answers are as Vesper wrote them then.</p>
      <ol className="mt-8 space-y-6">
        {chat.messages.map(m => (
          <li key={m.id} className={m.role === 'user' ? 'flex justify-end' : 'flex gap-3'}>
            {m.role === 'user'
              ? (
                <div className="flex max-w-[85%] flex-col items-end gap-1.5">
                  {/* eslint-disable-next-line @next/next/no-img-element -- a small data URI kept with the question */}
                  {m.picture?.startsWith('data:image/') && <img src={m.picture} alt="The picture sent" className="max-h-56 rounded-xl border border-line object-contain" />}
                  <p className="whitespace-pre-wrap rounded-2xl rounded-br-md bg-haze px-4 py-2.5">
                    {m.kind === 'research' && <span className="mr-1.5 rounded bg-star/15 px-1.5 py-0.5 text-xs font-semibold text-star">Research</span>}
                    {m.text}
                  </p>
                </div>
              )
              : (
                <>
                  <Star className="mt-1 size-5 shrink-0 text-star" />
                  <div className="min-w-0 flex-1 leading-relaxed"><Markdown text={m.text} share={token} /></div>
                </>
              )}
          </li>
        ))}
      </ol>
      <p className="mt-10 border-t border-line/60 pt-4 text-center text-xs text-mist/70">Vesper can be wrong. Check the sources for anything important.</p>
    </main>
  );
}
