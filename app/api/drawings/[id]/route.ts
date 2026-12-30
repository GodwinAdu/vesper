/** GET /api/drawings/<id>: one of the signed-in person's drawings, nobody else's */
import { currentUser } from '@/lib/session';
import { DRAWING_ID, getDrawing } from '@/lib/uses';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) return new Response('Sign in first', { status: 401 });
  const drawing = DRAWING_ID.test(id) ? await getDrawing(user.id, id) : undefined;
  if (!drawing) return new Response('Not found', { status: 404 });
  return new Response(Buffer.from(drawing.image, 'base64'), {
    headers: {
      'content-type': drawing.type,
      'cache-control': 'private, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
      'content-disposition': `inline; filename="vesper-${id.slice(2, 10)}.${drawing.type.split('/')[1]}"`,
    },
  });
}
