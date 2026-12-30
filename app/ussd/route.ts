/**
 * POST /ussd: each step of a USSD call, from Kernova, signed with KERNOVA_APP_KEY. Answers `CON …`
 * (a screen that waits for input) or `END …` (the last screen) in plain text, within Kernova's 8
 * seconds: the answer itself goes by SMS after (lib/ussd.ts).
 */
import { after } from 'next/server';
import { kernovaSent } from '@/lib/kernova';
import { phoneNumber } from '@/lib/sign-in';
import { choose, stepOf } from '@/lib/ussd';

export const dynamic = 'force-dynamic';

const answer = (text: string, status = 200) => new Response(text, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });

export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > 8192) return answer('END Too long', 413);
  if (!kernovaSent(raw, request.headers.get('kernova-signature'))) return answer('Not from Kernova', 401);
  const form = new URLSearchParams(raw);
  const phone = phoneNumber(form.get('phoneNumber') ?? '');
  if (!phone) return answer('END Vesper needs a phone number it can text.');

  const step = stepOf(form.get('text') ?? '');
  if (step.ask === undefined) return answer(step.reply);
  try {
    const chosen = await choose(phone, step.ask);
    if (chosen.send) {
      after(async () => {
        try { await chosen.send!(); } catch (err) { console.error('[vesper] ussd:', (err as Error).message); }
      });
    }
    return answer(chosen.reply);
  } catch (err) {
    console.error('[vesper] ussd step:', (err as Error).message);
    return answer("END Vesper can't answer right now. Dial again in a while.");
  }
}
