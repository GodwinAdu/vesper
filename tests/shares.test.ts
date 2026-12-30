import { beforeEach, describe, expect, it } from 'vitest';
import { beginAnswer, deleteChat, endAnswer } from '../lib/chats';
import { db } from '../lib/db';
import { drawingShared, shareChat, sharedChat, shareOf, stopSharing } from '../lib/shares';
import { keepDrawing } from '../lib/uses';

beforeEach(async () => {
  for (const table of ['chats', 'messages', 'answers', 'drawings', 'shares']) await db.run(`DELETE FROM ${table}`);
});

async function chatWith(userId: string, turns: Array<[string, string]>) {
  let chatId: string | undefined;
  for (const [q, a] of turns) {
    const { chat } = await beginAnswer(userId, chatId, q, 'fun');
    chatId = chat.id;
    await endAnswer(chat.id, a, 'fun', false);
  }
  return chatId!;
}

describe('shared chats', () => {
  it('shows the chat as it was when shared, and the same link brings it up to date', async () => {
    const chatId = await chatWith('u1', [['One?', 'First.']]);
    const token = (await shareChat('u1', chatId))!;
    expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    const { chat } = await beginAnswer('u1', chatId, 'Two?', 'fun');
    await endAnswer(chat.id, 'Second.', 'fun', false);

    expect((await sharedChat(token))!.messages.map(m => m.text)).toEqual(['One?', 'First.']);
    expect(await shareChat('u1', chatId)).toBe(token);
    expect((await sharedChat(token))!.messages.map(m => m.text)).toEqual(['One?', 'First.', 'Two?', 'Second.']);
  });

  it("can't share someone else's chat, and stops when asked or when the chat goes", async () => {
    const chatId = await chatWith('u1', [['Mine?', 'Yes.']]);
    expect(await shareChat('u2', chatId)).toBeNull();
    const token = (await shareChat('u1', chatId))!;
    expect(await stopSharing('u2', chatId)).toBe(false);
    expect(await sharedChat(token)).not.toBeNull();
    expect(await stopSharing('u1', chatId)).toBe(true);
    expect(await sharedChat(token)).toBeNull();

    const again = (await shareChat('u1', chatId))!;
    expect(again).not.toBe(token);
    await deleteChat('u1', chatId);
    expect(await sharedChat(again)).toBeNull();
    expect(await shareOf('u1', chatId)).toBeNull();
  });

  it("shows a shared chat's drawings to the link's readers, and no other drawings", async () => {
    const chatId = await chatWith('u1', [['Draw a cat', 'ok']]);
    const other = await chatWith('u1', [['Draw a dog', 'ok']]);
    const cat = await keepDrawing('u1', chatId, 'a cat', { image: 'aGk=', type: 'image/png' });
    const dog = await keepDrawing('u1', other, 'a dog', { image: 'aGk=', type: 'image/png' });
    const token = (await shareChat('u1', chatId))!;
    expect(await drawingShared(token, cat)).toBe(true);
    expect(await drawingShared(token, dog)).toBe(false);
    expect(await drawingShared('not-a-token', cat)).toBe(false);
  });

  it('leaves out answers that failed, and refuses odd tokens', async () => {
    const { chat } = await beginAnswer('u1', undefined, 'Broken?', 'fun');
    await endAnswer(chat.id, 'Half an ans', 'fun', true);
    const token = (await shareChat('u1', chat.id))!;
    expect((await sharedChat(token))!.messages.map(m => m.text)).toEqual(['Broken?']);
    expect(await sharedChat('../../etc')).toBeNull();
  });
});
