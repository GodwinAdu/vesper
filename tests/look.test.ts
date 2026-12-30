import { describe, expect, it } from 'vitest';
import { describePicture, lookPrompt, MOST_THUMB_CHARS, pictureOk } from '../lib/look';

describe('pictures', () => {
  it('takes JPEG, PNG and WebP data URIs, small enough, and nothing else', () => {
    expect(pictureOk('data:image/jpeg;base64,/9j/4AAQ')).toBe(true);
    expect(pictureOk('data:image/png;base64,iVBORw0KGgo=')).toBe(true);
    expect(pictureOk('data:image/webp;base64,UklGR==')).toBe(true);
    expect(pictureOk('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false);
    expect(pictureOk('https://example.com/a.jpg')).toBe(false);
    expect(pictureOk('data:image/jpeg;base64,abc"><script>')).toBe(false);
    expect(pictureOk(`data:image/jpeg;base64,${'A'.repeat(MOST_THUMB_CHARS)}`, MOST_THUMB_CHARS)).toBe(false);
    expect(pictureOk(42)).toBe(false);
  });

  it('asks a vision model with the picture and the question, trying the next model when one fails', async () => {
    const asked: any[] = [];
    const model = async (request: any) => {
      asked.push(request);
      if (asked.length === 1) throw new Error('busy');
      return { content: '  A plate of jollof rice.  ', usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 } };
    };
    const image = 'data:image/jpeg;base64,/9j/4AAQ';
    expect(await describePicture(image, 'What food is this?', model, ['free:vision', 'gemini:gemini-3.5-flash-lite'])).toBe('A plate of jollof rice.');
    expect(asked.map(r => r.model)).toEqual(['free:vision', 'gemini:gemini-3.5-flash-lite']);
    expect(asked[0].messages[0].parts).toEqual([{ type: 'text', text: lookPrompt('What food is this?') }, { type: 'image', url: image }]);
    expect(lookPrompt('What food is this?')).toContain('"What food is this?"');
    expect(lookPrompt('')).toContain("Don't say who a person is from their face");
  });
});
