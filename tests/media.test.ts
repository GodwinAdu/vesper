import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { beginAnswer, deleteChat } from '../lib/chats';
import { db } from '../lib/db';
import { draw, MediaError, speak, speakable, transcribe } from '../lib/media';
import { drawingLine, getDrawing, keepDrawing, takeUse } from '../lib/uses';
import { DRAWING_LINE } from '../components/markdown';

beforeEach(async () => {
  for (const table of ['chats', 'messages', 'answers', 'uses', 'drawings']) await db.run(`DELETE FROM ${table}`);
  delete process.env.VESPER_DRAWINGS_A_DAY;
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('speakable', () => {
  it('reads the words, not the sources, code, marks, citations or addresses', () => {
    const answer = [
      '## Today',
      'It is **sunny** in Accra [1][2], see [the forecast](https://example.com/f) or https://example.com/x.',
      '- Take `water`',
      '```js',
      'console.log(1)',
      '```',
      '![a cat](/api/drawings/d_0123456789abcdef0123456789abcdef)',
      '**Sources**',
      '1. [Weather](https://example.com/w)',
    ].join('\n');
    const spoken = speakable(answer);
    expect(spoken).toContain('It is sunny in Accra, see the forecast or.');
    expect(spoken).toContain('Take water');
    expect(spoken).toContain('There is a code block here.');
    expect(spoken).not.toMatch(/Sources|https?:|\[\d\]|console\.log|##|\*\*|api\/drawings/);
  });

  it('stops a long answer at a sentence near the limit', () => {
    const long = 'This is a sentence. '.repeat(400);
    const spoken = speakable(long);
    expect(spoken.length).toBeLessThanOrEqual(4000);
    expect(spoken.endsWith('.')).toBe(true);
  });
});

describe('the model API calls', () => {
  it('asks for speech, and says what to set up when no provider can', async () => {
    const fetchMock = vi.fn(async () => Response.json({ error: { message: 'No provider here can make speech' } }, { status: 501 }));
    vi.stubGlobal('fetch', fetchMock);
    const err = await speak('Hello there').catch(e => e);
    expect(err).toBeInstanceOf(MediaError);
    expect(err.status).toBe(501);
    expect(err.message).toMatch(/GEMINI_API_KEY/);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/models\/v1\/audio\/speech$/);
    expect(JSON.parse(init.body as string)).toEqual({ input: 'Hello there' });
  });

  it("says Groq's voice terms need accepting, and hides the button (501)", async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: { message: 'Groq speech error (400): The model requires terms acceptance.' } }, { status: 400 })));
    const err = await speak('Hello').catch(e => e);
    expect(err.status).toBe(501);
    expect(err.message).toMatch(/terms/);
  });

  it('sends a recording as multipart and returns the text', async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const form = init.body as FormData;
      expect((form.get('file') as File).name).toBe('recording.webm');
      return Response.json({ text: ' Good evening ' });
    });
    vi.stubGlobal('fetch', fetchMock);
    expect(await transcribe(new Blob(['x'], { type: 'audio/webm' }), 'recording.webm')).toBe('Good evening');
  });

  it('returns a drawing and its type, and refuses an unknown type', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: [{ b64_json: 'aGk=', mime_type: 'text/html' }] })));
    expect(await draw('a cat')).toEqual({ image: 'aGk=', type: 'image/png' });
  });

  it('says the agent server is down when it is', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
    await expect(draw('a cat')).rejects.toThrow(/agent server/);
  });
});

describe('uses and drawings', () => {
  it('counts a day of drawings per person', async () => {
    process.env.VESPER_DRAWINGS_A_DAY = '2';
    expect(await takeUse('u1', 'draw')).toBeNull();
    expect(await takeUse('u1', 'draw')).toBeNull();
    expect(await takeUse('u1', 'draw')).toMatch(/all the pictures/);
    expect(await takeUse('u2', 'draw')).toBeNull();
    expect(await takeUse('u1', 'speak')).toBeNull();
  });

  it("serves a drawing to its owner only, and deletes it with its chat", async () => {
    const { chat } = await beginAnswer('u1', undefined, '🎨 Draw: a cat', 'fun');
    const id = await keepDrawing('u1', chat.id, 'a cat', { image: 'aGk=', type: 'image/png' });
    expect(await getDrawing('u1', id)).toMatchObject({ id, type: 'image/png', image: 'aGk=' });
    expect(await getDrawing('u2', id)).toBeUndefined();
    await deleteChat('u1', chat.id);
    expect(await getDrawing('u1', id)).toBeUndefined();
  });

  it('writes a line the page shows as the picture, whatever the description holds', () => {
    const line = drawingLine('a [weird]\n cat](https://evil.example/x.png)', 'd_0123456789abcdef0123456789abcdef');
    const m = line.match(DRAWING_LINE);
    expect(m?.[2]).toBe('/api/drawings/d_0123456789abcdef0123456789abcdef');
    expect('![x](https://evil.example/x.png)').not.toMatch(DRAWING_LINE);
  });
});
