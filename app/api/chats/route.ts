/** GET /api/chats: the signed-in person's chats, newest first */
import { listChats } from '@/lib/chats';
import { currentUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await currentUser();
  if (!user) return Response.json({ error: 'Sign in first' }, { status: 401 });
  return Response.json({ chats: await listChats(user.id) });
}
