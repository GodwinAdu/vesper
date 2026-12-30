/** Calls to Kernova Cloud with the app's key: Kernova Messages (sign-in codes and USSD answers by SMS), and checking what Kernova sends (USSD steps) */
import { createHmac, timingSafeEqual } from 'node:crypto';

export class KernovaError extends Error {
  constructor(message: string, readonly code: string) { super(message); }
}

export const messagesReady = () => Boolean(process.env.KERNOVA_MESSAGES_URL && process.env.KERNOVA_APP_KEY);

/** One POST to Kernova Messages. Its refusals have a sentence for people and a code */
export async function messages<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${process.env.KERNOVA_MESSAGES_URL}${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.KERNOVA_APP_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const data = await res.json().catch(() => ({})) as T & { error?: string; code?: string };
  if (!res.ok) throw new KernovaError(data.error || `Kernova answered ${res.status}`, data.code || String(res.status));
  return data;
}

/**
 * True when Kernova sent this body, in the last 5 minutes: `kernova-signature` is `t=<time>,v1=<HMAC-SHA256
 * of "<time>.<body>" with KERNOVA_APP_KEY>`. Without a key while developing, anything is taken, to try
 * the menu with curl; in production, nothing is.
 */
export function kernovaSent(rawBody: string, header: string | null, at = Date.now()): boolean {
  const key = process.env.KERNOVA_APP_KEY;
  if (!key) return process.env.NODE_ENV !== 'production';
  const parts = Object.fromEntries((header ?? '').split(',').map(p => p.split('=') as [string, string]));
  const t = Number(parts.t);
  if (!Number.isFinite(t) || Math.abs(at / 1000 - t) > 300 || !parts.v1) return false;
  const expected = createHmac('sha256', key).update(`${t}.${rawBody}`).digest('hex');
  return parts.v1.length === expected.length && timingSafeEqual(Buffer.from(parts.v1), Buffer.from(expected));
}
