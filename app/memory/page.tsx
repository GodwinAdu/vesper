import Link from 'next/link';
import { forgetMemory } from '@/lib/actions';
import { memoriesOf, type Memory } from '@/lib/memory';
import { requireUser } from '@/lib/session';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'What Vesper remembers' };

export default async function MemoryPage() {
  const user = await requireUser();
  let memories: Memory[] = [];
  let failed = false;
  try {
    memories = await memoriesOf(user.id);
  } catch (err) {
    console.error('[memory]', (err as Error).message);
    failed = true;
  }
  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <Link href="/" className="text-sm text-mist underline underline-offset-4">← Back to chats</Link>
      <h1 className="mt-4 text-2xl font-semibold">What Vesper remembers about you</h1>
      <p className="mt-2 text-mist">Vesper keeps what you tell it about yourself, to answer better next time. Only you see it. Delete anything you don't want it to keep.</p>
      {failed && <p role="alert" className="mt-6 text-bad">Vesper's memory can't be reached right now. Try again in a minute.</p>}
      {!failed && memories.length === 0 && <p className="mt-6 rounded-xl border border-line bg-dusk/60 p-4 text-mist">Nothing yet. Tell Vesper "remember that I live in Kumasi", and it shows up here.</p>}
      <ul className="mt-6 space-y-2">
        {memories.map(m => (
          <li key={m.id} className="flex items-start justify-between gap-3 rounded-xl border border-line bg-dusk/60 px-4 py-3">
            <span>{m.content}</span>
            <form action={forgetMemory}>
              <input type="hidden" name="id" value={m.id} />
              <button className="text-sm text-mist underline underline-offset-4 hover:text-bad">Forget</button>
            </form>
          </li>
        ))}
      </ul>
    </main>
  );
}
