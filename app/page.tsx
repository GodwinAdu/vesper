import Link from 'next/link';
import { ChatApp } from '@/components/chat-app';
import { Star } from '@/components/star';
import { canSee } from '@/lib/ask';
import { listChats } from '@/lib/chats';
import { currentUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const user = await currentUser();
  if (user) return <ChatApp phone={user.phone} startMood={user.mood} startChats={await listChats(user.id)} sees={canSee()} />;
  return (
    <main className="mx-auto flex min-h-full max-w-3xl flex-col items-center justify-center px-6 py-16 text-center">
      <Star className="size-14 text-star twinkle" />
      <h1 className="mt-6 text-4xl font-semibold tracking-tight sm:text-5xl">Vesper</h1>
      <p className="mt-4 max-w-xl text-lg text-mist">A quick, witty assistant that knows what's happening now. It reads the web as you talk, and shows you where it read it.</p>
      <Link href="/login" className="button mt-8 px-8 text-base">Start talking</Link>
      <ul className="mt-14 grid gap-4 text-left text-sm sm:grid-cols-3">
        <li className="rounded-xl border border-line bg-dusk/60 p-4"><strong className="text-star">Today's news</strong><br /><span className="text-mist">It searches before it answers, and cites every source.</span></li>
        <li className="rounded-xl border border-line bg-dusk/60 p-4"><strong className="text-star">Your mood</strong><br /><span className="text-mist">Fun and cheeky, or straight to the point.</span></li>
        <li className="rounded-xl border border-line bg-dusk/60 p-4"><strong className="text-star">Remembers you</strong><br /><span className="text-mist">Only what you'd expect, and you can delete any of it.</span></li>
      </ul>
      <p className="mt-12 text-xs text-mist/70">Built on <a className="underline underline-offset-4" href="https://docs.kernova.site">Kernova</a></p>
    </main>
  );
}
