import Link from 'next/link';
import { redirect } from 'next/navigation';
import { SignIn } from '@/components/sign-in';
import { Star } from '@/components/star';
import { currentUser } from '@/lib/session';

export const metadata = { title: 'Sign in · Vesper' };

export default async function LoginPage() {
  if (await currentUser()) redirect('/');
  return (
    <main className="flex min-h-full items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm">
        <Link href="/" className="mb-8 flex items-center justify-center gap-2 text-star"><Star className="size-8" /><span className="text-2xl font-semibold text-text">Vesper</span></Link>
        <div className="rounded-2xl border border-line bg-dusk/80 p-6 shadow-2xl shadow-black/40">
          <h1 className="mb-5 text-lg font-semibold">Sign in</h1>
          <SignIn />
        </div>
      </div>
    </main>
  );
}
