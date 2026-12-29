/** Calls to Kernova Cloud with the app's key: Kernova Messages (sign-in codes by SMS) */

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
