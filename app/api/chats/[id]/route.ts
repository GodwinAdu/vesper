/** GET /api/chats/:id: one of the person's chats with its messages. DELETE: deletes it */
import { deleteChat, getChat, getMessages } from '@/lib/chats';
import { currentUser } from '@/lib/session';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const user = await currentUser();
  if (!user) return Response.json({ error: 'Sign in first' }, { status: 401 });
  const { id } = await params;
  const [chat, messages] = await Promise.all([getChat(user.id, id), getMessages(user.id, id)]);
  if (!chat || !messages) return Response.json({ error: 'That chat is gone' }, { status: 404 });
  return Response.json({ chat, messages });
}

export async function DELETE(request: Request, { params }: Params) {
  const user = await currentUser();
  if (!user) return Response.json({ error: 'Sign in first' }, { status: 401 });
  const origin = request.headers.get('origin');
  if (origin && new URL(origin).host !== (request.headers.get('x-forwarded-host') ?? request.headers.get('host'))) return Response.json({ error: 'Not from this site' }, { status: 403 });
  const { id } = await params;
  return (await deleteChat(user.id, id)) ? new Response(null, { status: 204 }) : Response.json({ error: 'That chat is gone' }, { status: 404 });
}
