/**
 * GET /api/drawings/<id>: one of the signed-in person's drawings, nobody else's. With ?share=<token>,
 * a drawing in that shared chat, for anyone with the link.
 */
import { currentUser } from '@/lib/session';
import { drawingShared } from '@/lib/shares';
import { DRAWING_ID, drawingById, getDrawing } from '@/lib/uses';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!DRAWING_ID.test(id)) return new Response('Not found', { status: 404 });
  const share = new URL(request.url).searchParams.get('share');
  let drawing;
  if (share) {
    drawing = await drawingShared(share, id) ? await drawingById(id) : undefined;
  } else {
    const user = await currentUser();
    if (!user) return new Response('Sign in first', { status: 401 });
    drawing = await getDrawing(user.id, id);
  }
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
