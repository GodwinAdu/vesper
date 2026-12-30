// Sets up Vesper's Telegram bot. Needs TELEGRAM_BOT_TOKEN (from BotFather), in the environment or .env.local.
//
//   npm run telegram -- hook https://vesper.kernova.site   Telegram sends messages to the app (production)
//   npm run telegram -- unhook                             stops that
//   npm run telegram -- poll [http://localhost:3000]       while developing: fetches messages from Telegram
//                                                          and hands them to the app running here
//
// The webhook's secret is made from the token, the same way as in lib/telegram/api.ts.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';

if (!process.env.TELEGRAM_BOT_TOKEN && existsSync('.env.local')) process.loadEnvFile('.env.local');
const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
if (!token) {
  console.error('Set TELEGRAM_BOT_TOKEN first: message @BotFather on Telegram, send /newbot, and put the token in .env.local.');
  process.exit(1);
}
const secret = createHash('sha256').update(`vesper-telegram:${token}`).digest('hex');

async function bot(method, body, ms = 60_000) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
    signal: AbortSignal.timeout(ms),
  });
  const data = await res.json().catch(() => ({}));
  if (!data.ok) throw new Error(`${method}: ${data.description ?? res.status}`);
  return data.result;
}

const COMMANDS = [
  { command: 'new', description: 'Start a new chat' },
  { command: 'draw', description: 'Draw a picture: /draw a lion in kente cloth' },
  { command: 'research', description: 'A short report with sources: /research cocoa prices' },
  { command: 'mood', description: 'How I talk: /mood fun or /mood straight' },
  { command: 'help', description: 'What I can do' },
  { command: 'stop', description: 'Unlink this Telegram account' },
];

const [what, arg] = process.argv.slice(2);
const me = await bot('getMe');

if (what === 'hook') {
  const base = (arg ?? '').replace(/\/+$/, '');
  if (!/^https:\/\//.test(base)) {
    console.error('Give the app\'s https address: npm run telegram -- hook https://vesper.kernova.site');
    process.exit(1);
  }
  await bot('setWebhook', { url: `${base}/api/telegram`, secret_token: secret, allowed_updates: ['message'], drop_pending_updates: false });
  await bot('setMyCommands', { commands: COMMANDS });
  const info = await bot('getWebhookInfo');
  console.log(`@${me.username} now sends messages to ${info.url}`);
} else if (what === 'unhook') {
  await bot('deleteWebhook');
  console.log(`@${me.username} has no webhook now.`);
} else if (what === 'poll') {
  const app = (arg ?? 'http://localhost:3000').replace(/\/+$/, '');
  // A bot gets messages one way at a time: polling stops the webhook
  await bot('deleteWebhook');
  await bot('setMyCommands', { commands: COMMANDS });
  console.log(`Message @${me.username} on Telegram. Handing messages to ${app}/api/telegram (Ctrl+C to stop).`);
  let offset = 0;
  for (;;) {
    let updates = [];
    try {
      updates = await bot('getUpdates', { offset, timeout: 30, allowed_updates: ['message'] }, 40_000);
    } catch (err) {
      console.error(err.message);
      await new Promise(r => setTimeout(r, 5000));
      continue;
    }
    for (const update of updates) {
      offset = update.update_id + 1;
      const res = await fetch(`${app}/api/telegram`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': secret },
        body: JSON.stringify(update),
      }).catch(err => ({ status: err.message }));
      console.log(`update ${update.update_id}: ${res.status}`);
    }
  }
} else {
  console.error('npm run telegram -- hook <https address> | unhook | poll [app address]');
  process.exit(1);
}
