import { beforeEach, describe, expect, it } from 'vitest';
import { beginAnswer, ChatError, deleteChat, endAnswer, getMessages, listChats, titleOf } from '../lib/chats';
import { db } from '../lib/db';

beforeEach(async () => {
  for (const table of ['chats', 'messages', 'answers']) await db.run(`DELETE FROM ${table}`);
  delete process.env.VESPER_ANSWERS_A_DAY;
});

describe('chats', () => {
  it('starts a chat named after the question, and sends the earlier turns with the next', async () => {
    const first = await beginAnswer('u1', undefined, 'What is the weather in Accra today?', 'fun');
    expect(first.created).toBe(true);
    expect(first.chat.title).toBe('What is the weather in Accra today?');
    expect(first.history).toEqual([]);
    await endAnswer(first.chat.id, 'Sunny [1].', 'fun', false);
    const next = await beginAnswer('u1', first.chat.id, 'And tomorrow?', 'straight');
    expect(next.created).toBe(false);
    expect(next.history).toEqual([{ role: 'user', content: 'What is the weather in Accra today?' }, { role: 'assistant', content: 'Sunny [1].' }]);
  });

  it('answers one question at a time in a chat', async () => {
    const { chat } = await beginAnswer('u1', undefined, 'one', 'fun');
    await expect(beginAnswer('u1', chat.id, 'two', 'fun')).rejects.toThrow(/still answering/);
    await endAnswer(chat.id, 'done', 'fun', false);
    await expect(beginAnswer('u1', chat.id, 'two', 'fun')).resolves.toBeTruthy();
  });

  it("keeps each person's chats their own", async () => {
    const { chat } = await beginAnswer('u1', undefined, 'mine', 'fun');
    await endAnswer(chat.id, 'ok', 'fun', false);
    expect(await listChats('u2')).toEqual([]);
    expect(await getMessages('u2', chat.id)).toBeNull();
    await expect(beginAnswer('u2', chat.id, 'sneaky', 'fun')).rejects.toBeInstanceOf(ChatError);
    expect(await deleteChat('u2', chat.id)).toBe(false);
    expect(await deleteChat('u1', chat.id)).toBe(true);
    expect(await getMessages('u1', chat.id)).toBeNull();
  });

  it('limits answers a day per person', async () => {
    process.env.VESPER_ANSWERS_A_DAY = '2';
    for (const text of ['a', 'b']) await endAnswer((await beginAnswer('u1', undefined, text, 'fun')).chat.id, 'x', 'fun', false);
    await expect(beginAnswer('u1', undefined, 'c', 'fun')).rejects.toMatchObject({ status: 429 });
    await expect(beginAnswer('u2', undefined, 'c', 'fun')).resolves.toBeTruthy();
  });

  it('shortens long titles at a word', () => {
    expect(titleOf('  a\n b ')).toBe('a b');
    const long = titleOf('word '.repeat(30));
    expect(long.length).toBeLessThanOrEqual(58);
    expect(long.endsWith('word…')).toBe(true);
  });
});
