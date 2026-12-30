/**
 * Vesper by USSD, for phones without data: a menu of questions (USSD takes only digits), and the
 * answer by SMS a minute later (a step has 8 seconds; an answer takes longer). Each answer costs a
 * message, so a number gets a few a day, and everyone together a few hundred.
 */
import { askVesper } from './ask';
import { beginAnswer, ChatError, endAnswer } from './chats';
import { messages, messagesReady } from './kernova';
import { speakable } from './media';
import { sourcesOf } from './telegram/format';
import { takeUse } from './uses';
import { userForPhone } from './users';
import { hostOf } from './vesper';

/** A phone shows at most this much of a screen */
export const MOST_SCREEN = 182;
/** Two SMS parts */
const MOST_SMS = 306;
const ussdADay = () => Number(process.env.VESPER_USSD_SMS_A_DAY) || 200;

interface Item { label: string; ask?: string; items?: Item[] }

const CITIES = ['Accra', 'Kumasi', 'Tamale', 'Takoradi', 'Cape Coast'];

export const MENU: Item = {
  label: 'Vesper: what is happening now',
  items: [
    { label: 'Ghana news today', ask: 'What are the three biggest news stories in Ghana today?' },
    { label: 'World news today', ask: 'What are the three biggest world news stories today?' },
    {
      label: 'Money',
      items: [
        { label: 'Cedi to dollar today', ask: 'What is the cedi to US dollar exchange rate today?' },
        { label: 'Fuel prices', ask: 'What are petrol and diesel prices in Ghana right now?' },
        { label: 'Cocoa price', ask: "What is the world cocoa price today, and Ghana's farmgate price this season?" },
      ],
    },
    {
      label: 'Football',
      items: [
        { label: 'Black Stars', ask: 'What is the latest news on the Black Stars?' },
        { label: 'Ghana Premier League', ask: 'What are the latest Ghana Premier League results, and who leads the table?' },
        { label: 'Big European games', ask: 'What were the latest big European football results?' },
      ],
    },
    { label: 'Weather', items: CITIES.map(city => ({ label: city, ask: `What's the weather in ${city}, Ghana, today and tomorrow?` })) },
  ],
};

const screen = (item: Item, note = '') =>
  `CON ${note}${item.label}\n${item.items!.map((it, i) => `${i + 1}. ${it.label}`).join('\n')}${item === MENU ? '' : '\n0. Back'}`;

export type Step = { reply: string; ask?: undefined } | { reply?: undefined; ask: Item };

/**
 * Where the caller is in the menu, from everything typed so far (`1*3`): 0 goes back, and a number
 * that isn't on the screen keeps them where they were.
 */
export function stepOf(text: string): Step {
  const path: Item[] = [MENU];
  let note = '';
  for (const input of text === '' ? [] : text.split('*')) {
    const here = path[path.length - 1];
    if (input === '0' && path.length > 1) { path.pop(); note = ''; continue; }
    const next = /^\d{1,2}$/.test(input) ? here.items![Number(input) - 1] : undefined;
    if (!next) { note = 'Choose a number.\n'; continue; }
    if (next.ask) return { ask: next };
    path.push(next);
    note = '';
  }
  return { reply: screen(path[path.length - 1], note) };
}

/** The answer to the chosen question, ready for the caller: END now, and the SMS to send after */
export async function choose(phone: string, item: Item): Promise<{ reply: string; send?: () => Promise<void> }> {
  const user = await userForPhone(phone);
  const full = await takeUse(user.id, 'ussd', { most: ussdADay(), full: 'Vesper has sent all the SMS answers it can today. Dial again tomorrow.' });
  if (full) return { reply: `END ${full}` };
  return {
    reply: `END Vesper is finding out: ${item.label}. The answer comes by SMS in about a minute.`,
    send: () => answerBySms(user.id, phone, user.mood, item.ask!),
  };
}

async function answerBySms(userId: string, phone: string, mood: 'fun' | 'straight', question: string): Promise<void> {
  let text = '';
  let failed = false;
  // A new chat for each: it shows on the web, under the question
  let started;
  try {
    started = await beginAnswer(userId, undefined, question, mood);
  } catch (err) {
    if (!(err instanceof ChatError)) throw err;
    await sendSms(phone, err.message);
    return;
  }
  const { chat, history } = started;
  try {
    for await (const event of askVesper({ userId, question, history, mood, channel: 'sms', signal: AbortSignal.timeout(150_000) })) {
      if (event.kind === 'text') text += event.text;
      else if (event.kind === 'error') failed = true;
    }
  } catch (err) {
    console.error('[vesper] ussd answer:', (err as Error).message);
    failed = true;
  } finally {
    await endAnswer(chat.id, text, mood, failed && !text).catch(err => console.error('[vesper] keeping the answer:', err.message));
  }
  await sendSms(phone, text ? smsText(text) : "Vesper couldn't find that out right now. Dial again in a while.");
}

export async function sendSms(to: string, text: string) {
  if (!messagesReady()) {
    // Developing without Kernova Messages: the SMS is shown here instead
    console.log(`[vesper] SMS to ${to.slice(0, 6)}…${to.slice(-2)}: ${text}`);
    return;
  }
  try {
    await messages('/sms', { to, text });
  } catch (err) {
    console.error('[vesper] ussd sms:', (err as Error).message);
  }
}

/** GSM 03.38, the characters an SMS carries plainly: others would send the message as Unicode, in more parts */
const GSM = /[^A-Za-z0-9 \n\r@£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà^{}\\[~\]|€]/g;

export function toGsm(text: string): string {
  return text
    .replace(/[‘’‚′]/g, "'").replace(/[“”„″]/g, '"')
    .replace(/[–—−]/g, '-').replace(/…/g, '...').replace(/(?:GH)?₵ ?/g, 'GHS ').replace(/•/g, '-').replace(/\s*(?:→|⇒|➜)\s*/g, ' -> ').replace(/≈|∼/g, '~').replace(/×/g, 'x').replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/\s?°\s?([CF])\b/g, '$1').replace(/°/g, ' deg')
    .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' ').replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
    .replace(GSM, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .trim();
}

/** An answer as an SMS: plain, in two parts at most, with the first source's site at the end */
export function smsText(answer: string): string {
  const first = [...sourcesOf(answer).values()][0];
  const source = first ? ` (${hostOf(first)})` : '';
  let body = toGsm(speakable(answer).replace(/\n+/g, ' '));
  const room = MOST_SMS - source.length;
  if (body.length > room) {
    const cut = body.slice(0, room - 3);
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
    body = end > room / 2 ? cut.slice(0, end + 1) : `${cut.replace(/\s+\S*$/, '')}...`;
    // Not on a list's next number ("… Hohoe. 3.")
    body = body.replace(/\s+\d{1,2}[.)]$/, '');
  }
  return `${body}${source}`;
}
