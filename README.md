# Vesper

An assistant that knows what's happening now. Ask it anything: it searches the web while it answers,
reads the pages worth reading, and cites what it used. It remembers what you tell it about yourself,
and only you see that.

Vesper is a showcase for the [Kernova](https://docs.kernova.site) framework: it's an ordinary
Next.js app with one Kernova agent, and Kernova does the hard parts.

| Vesper does | With Kernova's |
|---|---|
| Answers with free models, or Groq when there's a key, and tries another model when one fails | model router and free model profiles (`free:tools`, `free:smart`, `free:fast`) |
| Searches the web and reads pages | built-in `web-search` (free search) and `web-read` tools |
| Remembers facts about each person, and forgets them on request | memory, kept per user |
| Streams the answer and shows what it's doing ("Searching the web: …") | agent streaming and status events |
| Signs people in with a code by SMS | Kernova Messages (`/otp/send`, `/otp/check`) |
| Looks at pictures people send | free vision models (`free:vision`), in a second agent |
| Deep research: several searches, the best pages, one cited report | a third agent with a longer time limit, and the same free tools |
| Works out sums exactly | built-in `math-eval` tool |

## What's in phase 1

- Sign-in with a code by SMS. While developing, the code is shown on the page.
- Streaming chat with live web search and cited sources.
- Two moods: **Fun**, quick and a little cheeky, and **Straight**, plain and short.
- Chat history: open, continue and delete chats.
- A memory page: see what Vesper remembers about you, and make it forget.
- Limits: 150 answers a day per person, 3 sign-in codes per 10 minutes per number, and at most 280
  SMS a day in all.

## Phase 2

- **Pictures:** 📷, or paste one. The browser makes it small, the `look` agent describes it, and Vesper
  answers. The description is kept, so you can ask more about the picture. This needs a free key for a
  provider with vision models; `GEMINI_API_KEY` (Google AI Studio) is the quickest. Without one, the
  button doesn't show.
- **Deep research:** switch it on under the box. In about 30 seconds, Vesper plans up to 4 searches,
  reads 2 pages for each, and writes a short report with sources.
- **Sums:** money, percentages and conversions are worked out with `math-eval`, not guessed.
- **▶ Run** on JavaScript code blocks: the code runs in your own browser, walled off (no page, no
  network, 5 seconds at most), never on Vesper's server. Vesper writes a program for long sums.
- 🎤 **Ask by voice**: press, talk, press again. What you said goes in the box, to check before sending.
- 🔊 **Read aloud** under every answer, without the sources, code or web addresses.
- 🎨 **Draw**: switch it on, or start with `/draw`, and describe a picture. It's kept in the chat; only
  you can open it.

Voice and drawing go through Kernova's model API on the agent server (`gateway: { models: true }`), with
the app's own providers: listening needs `GROQ_API_KEY` or Cloudflare Workers AI, reading aloud needs Groq
(with its voice model's terms accepted in the Groq console) or `GEMINI_API_KEY`, and drawing needs
Cloudflare Workers AI (`CLOUDFLARE_AI_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`). A button whose provider is
missing goes away the first time it's pressed. Each person gets 100 recordings, 100 readings and 10
drawings a day.

## Sharing a chat

**↗ Share** in a chat's header makes a link anyone can read without signing in: the chat as it was
then, its pictures and drawings included, never what Vesper remembers. **Update it** brings the same link
up to date; **Stop sharing**, or deleting the chat, ends it. Shared pages are kept out of search engines.

## Daily briefing

**☀️ Daily briefing** in the sidebar: up to five topics, an hour (Ghana time, GMT), and where it goes:
Telegram (once linked), WhatsApp (only within 24 hours of the person's last message there, as WhatsApp
allows), SMS (a short version), or only the chats. Each briefing is also kept as a chat. **Save and try it
now** makes one at once (twice a day).

Kernova's cron calls `/api/briefings/run` every hour ([kernova.json](kernova.json)). That call isn't
signed, so the route can only make briefings that are due and not made today, each claimed in the
database first. One that gets no answer (a busy model) is tried again at the next two runs. SMS briefings
use message credit: at most two a day for a person and 100 for everyone.

## Telegram

Message the bot and share your phone number once (Telegram confirms it's yours): you're the same person
as on the web, with the same chats and memory. Text, 📷 photos and 🎤 voice notes are questions;
`/draw`, `/research`, `/new`, `/mood fun|straight`, `/help` and `/stop` do the rest. Groups are ignored,
since everyone in one would share one person's chats.

1. Message [@BotFather](https://t.me/BotFather), send `/newbot`, and put the token in `TELEGRAM_BOT_TOKEN`.
2. Deployed: `npm run telegram -- hook https://<your app>`. Telegram then posts to `/api/telegram`, with
   a secret made from the token, so nobody else can.
3. While developing (no public address): `npm run telegram -- poll http://localhost:3000` fetches
   messages and hands them to the app. It turns the webhook off; run `hook` again after.

## USSD

For phones without data: dial Kernova's code with Vesper's number and pick from a menu (Ghana news,
world news, money, football, weather by city). USSD takes only digits and gives a step 8 seconds, so the
call ends at once and the answer comes **by SMS** about a minute later: plain text, two parts at most,
with the site it came from. It's also kept as a chat, for when they sign in on the web with that number.

- Turn USSD on in the project's **USSD** tab on Kernova Cloud (Pro, Always on), and SMS in **Messages**.
  Kernova signs each step with `KERNOVA_APP_KEY`; [app/ussd/route.ts](app/ussd/route.ts) refuses the rest.
- Each SMS costs message credit: a number gets 5 answers a day (`VESPER_USSD_A_DAY`) and everyone together
  200 (`VESPER_USSD_SMS_A_DAY`).
- While developing, without Kernova's keys, steps aren't signed and the SMS is printed in the log:
  `curl -d "phoneNumber=%2B233240000001&text=3*1" http://localhost:3000/ussd`.

There's no SMS channel for typed questions: Kernova Messages sends SMS but can't receive them yet.

## WhatsApp

Once the business's number is connected in Kernova's WhatsApp tab, people write to it and Vesper answers,
as the person with that number (WhatsApp vouches for it): the same chats and memory as on the web.
Questions, `research …`, `new`, `mood fun|straight` and `help`. Kernova passes on words only and can't
send pictures yet, so photos, voice notes and drawing stay on the web and Telegram.

WhatsApp opens on Kernova once Meta has approved Kernova as a Tech Provider; Vesper is ready for it.

## Run it

```sh
npm install
cp .env.example .env.local   # everything in it is optional while you develop
npm run dev                  # kernova dev: the app and the agent together
```

Open http://localhost:3000. If ports 3000 or 4555 are taken:
`npx kernova dev --port 3107 --agent-port 4567`.

With no keys, Vesper uses Kernova's keyless free models, which are slow, weaker and not private. A free
Groq key in `GROQ_API_KEY` makes it faster and better.

## Test

```sh
npm test          # vitest
npx tsc --noEmit
npx next build
```

## How it's built

- [agents/vesper.agent.ts](agents/vesper.agent.ts): the Kernova agent. It hands the request to `answer()`.
- [agents/look.agent.ts](agents/look.agent.ts), [lib/look.ts](lib/look.ts): describes pictures.
- [agents/research.agent.ts](agents/research.agent.ts), [lib/research.ts](lib/research.ts): deep research.
- [lib/vesper.ts](lib/vesper.ts): the answering loop. It has the tools, the instructions, the citations,
  the fallback models and the search limit.
- [app/api/chat/route.ts](app/api/chat/route.ts): the web app's chat route. It saves the chat, calls the
  agent and streams the answer to the page as NDJSON.
- [lib/sign-in.ts](lib/sign-in.ts), [lib/session.ts](lib/session.ts): sign-in codes and signed session cookies.
- [lib/chats.ts](lib/chats.ts), [lib/db.ts](lib/db.ts): chats and messages, in PostgreSQL (`DATABASE_URL`)
  or a SQLite file.
- [lib/media.ts](lib/media.ts), [components/voice.tsx](components/voice.tsx), [app/api/voice](app/api/voice),
  [app/api/draw/route.ts](app/api/draw/route.ts): voice and drawing through the model API. Drawings are kept
  in the database ([lib/uses.ts](lib/uses.ts)) and served to their owner only.
- [lib/telegram/](lib/telegram), [app/api/telegram/route.ts](app/api/telegram/route.ts): the Telegram channel. The
  webhook answers at once and handles the update after (`after()`), through the same agents and chats.
- [lib/ussd.ts](lib/ussd.ts), [app/ussd/route.ts](app/ussd/route.ts): the USSD menu and the SMS answers.
- [lib/whatsapp.ts](lib/whatsapp.ts), [app/api/kernova/whatsapp/route.ts](app/api/kernova/whatsapp/route.ts):
  WhatsApp, from Kernova's signed events.
- [lib/briefings.ts](lib/briefings.ts), [app/api/briefings/run/route.ts](app/api/briefings/run/route.ts),
  [app/briefing/page.tsx](app/briefing/page.tsx): the daily briefing, run by Kernova's cron.
- [lib/memory.ts](lib/memory.ts): reads and deletes a person's memories through the agent server,
  checking they're theirs.

## Deploy on Kernova Cloud

`kernova start` runs the web app and the agent server together. The agent server listens only inside
the app (`KERNOVA_URL` is `http://localhost:4555`), so people reach Vesper through the web app's sign-in
and limits, never the agents directly.

1. **The project.** New project from the GitHub repository. The build should be `npm run build` and the
   start `npm start` (`kernova start`, the web app and the agents): the first lines of the build log say
   which commands Kernova chose. If they differ, set these two in the project's settings.
2. **The database** comes by itself: Vesper uses `pg`, so Kernova gives it its own Postgres and sets
   `DATABASE_URL` ([Databases](https://www.kernovacloud.com/docs/databases)). Vesper makes its tables
   when it starts, and refuses to start in production without one.
3. **Settings** (Environment variables):

   | Name | Why | Needed |
   | --- | --- | --- |
   | `SESSION_SECRET` | Signs sign-in sessions: 32 random characters or more | Yes |
   | `KERNOVA_API_KEY` | Any long random text: the agent server then answers only the web app | Yes |
   | `GROQ_API_KEY` | Fast free answers, and listening to voice | Recommended |
   | `GEMINI_API_KEY` | Seeing pictures, and reading answers aloud | For 📷 and 🔊 |
   | `CLOUDFLARE_AI_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | Drawing | For 🎨 |
   | `TELEGRAM_BOT_TOKEN` | The Telegram bot | For Telegram |

   For reading aloud with Groq instead of Gemini, accept the terms of `canopylabs/orpheus-v1-english` in
   the Groq console.
4. **SMS** (Messages tab): **Turn on SMS** and buy a little credit. Sign-in codes, and USSD answers, go
   by SMS. Kernova then sets `KERNOVA_APP_KEY` and `KERNOVA_MESSAGES_URL` itself.
5. **Deploy**, sign in on the web with your number, and ask something.
6. **Telegram:** `npm run telegram -- hook https://<the app's address>` from your computer, with the
   same `TELEGRAM_BOT_TOKEN` in `.env.local`. Then message the bot.
7. **USSD** (USSD tab, Pro): **Turn on**. It also turns on Always on. Try the menu in the tab's
   simulator; real phones can dial it once Kernova's code opens.
8. **WhatsApp** (WhatsApp tab), once Meta has approved Kernova: connect the number. Events come to
   `/api/kernova/whatsapp`, the default path. **Check the app gets events** should say all's well.
9. **Daily briefings** need nothing more: Kernova reads the hourly cron from [kernova.json](kernova.json).
   After the deploy, **Scheduled jobs** (the **Automations** or **Cron jobs** tab) should list
   `/api/briefings/run`; **Run now** there makes any briefings that are due.

Limits a person a day, all changeable: 150 answers, 100 recordings, 100 readings aloud, 10 drawings,
5 USSD answers by SMS (200 for everyone), 2 briefings by SMS (100 for everyone) and 2 "try it now"
briefings. See [.env.example](.env.example).
