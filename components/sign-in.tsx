'use client';
import { useActionState } from 'react';
import { askForCode, signIn, type CodeState } from '@/lib/actions';

/** Two steps: the phone number, then the code that came by SMS */
export function SignIn() {
  const [asked, ask, asking] = useActionState<CodeState, FormData>(askForCode, {});
  const [checked, check, checking] = useActionState<CodeState, FormData>(signIn, {});
  const phone = asked.phone;

  if (!phone) {
    return (
      <form action={ask} className="space-y-4">
        <label className="block">
          <span className="text-sm font-medium">Your phone number</span>
          <input name="phone" type="tel" autoComplete="tel" inputMode="tel" required placeholder="024 123 4567" className="field mt-2" autoFocus />
        </label>
        {asked.error && <p role="alert" className="text-sm text-bad">{asked.error}</p>}
        <button className="button w-full" disabled={asking}>{asking ? 'Sending…' : 'Send me a code'}</button>
        <p className="text-center text-xs text-mist">We send a 6-digit code by SMS. No password to remember.</p>
      </form>
    );
  }
  return (
    <form action={check} className="space-y-4">
      <input type="hidden" name="phone" value={phone} />
      <label className="block">
        <span className="text-sm font-medium">The code sent to {phone}</span>
        <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{4,8}" required placeholder="123456" className="field mt-2 text-center font-mono text-2xl tracking-[0.4em]" autoFocus />
      </label>
      {asked.shownCode && (
        <p className="rounded-lg border border-star/30 bg-star/10 px-3 py-2 text-sm">
          No SMS here (developing or a preview): your code is <strong className="font-mono">{asked.shownCode}</strong>
        </p>
      )}
      {checked.error && <p role="alert" className="text-sm text-bad">{checked.error}</p>}
      <button className="button w-full" disabled={checking}>{checking ? 'Checking…' : 'Sign in'}</button>
      <button type="button" className="w-full text-sm text-mist underline underline-offset-4" onClick={() => location.reload()}>Use another number</button>
    </form>
  );
}
