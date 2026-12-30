/** Checks every costly route makes first: from this site, by someone signed in */
import { currentUser } from './session';

export const refuse = (status: number, message: string) => Response.json({ error: message }, { status });

/** Another site's page can't post here as someone: the session cookie is SameSite=Lax, and the origin must be ours */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  try { return new URL(origin).host === host; } catch { return false; }
}

/** The signed-in person, or the refusal to send back */
export async function guard(request: Request) {
  if (!sameOrigin(request)) return { refusal: refuse(403, 'Not from this site') };
  const user = await currentUser();
  if (!user) return { refusal: refuse(401, 'Sign in first') };
  return { user };
}
