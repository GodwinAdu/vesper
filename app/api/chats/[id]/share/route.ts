/**
 * The chat's link for anyone: GET says whether it's shared ({ path } or { path: null }), POST shares it
 * as it is now (the same link, brought up to date, if it was), DELETE stops sharing.
 */
import { guard } from '@/lib/guard';
import { currentUser } from '@/lib/session';
import { shareChat, shareOf, sharePath, stopSharing } from '@/lib/shares';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const user = await currentUser();
  if (!user) return Response.json({ error: 'Sign in first' }, { status: 401 });
  const token = await shareOf(user.id, (await params).id);
  return Response.json({ path: token ? sharePath(token) : null });
}

export async function POST(request: Request, { params }: Params) {
  const { user, refusal } = await guard(request);
  if (!user) return refusal;
  const token = await shareChat(user.id, (await params).id);
  return token ? Response.json({ path: sharePath(token) }) : Response.json({ error: 'That chat is gone' }, { status: 404 });
}

export async function DELETE(request: Request, { params }: Params) {
  const { user, refusal } = await guard(request);
  if (!user) return refusal;
  await stopSharing(user.id, (await params).id);
  return new Response(null, { status: 204 });
}
