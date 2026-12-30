/**
 * GET or POST /api/briefings/run: Kernova's cron calls it every hour (kernova.json). It claims the
 * briefings due now and makes them after answering. Calls aren't signed, but a call can only make
 * briefings that are due anyway, each once a day (lib/briefings.ts).
 */
import { after } from 'next/server';
import { runDue } from '@/lib/briefings';

export const dynamic = 'force-dynamic';

async function run() {
  const { claimed, make } = await runDue();
  if (claimed) after(make);
  return Response.json({ claimed });
}

export const GET = run;
export const POST = run;
