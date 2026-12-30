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

## Phase 2 so far

- **Pictures:** 📷, or paste one. The browser makes it small, the `look` agent describes it, and Vesper
  answers. The description is kept, so you can ask more about the picture. This needs a free key for a
  provider with vision models; `GEMINI_API_KEY` (Google AI Studio) is the quickest. Without one, the
  button doesn't show.
- **Deep research:** switch it on under the box. In about 30 seconds, Vesper plans up to 4 searches,
  reads 2 pages for each, and writes a short report with sources.
- **Sums:** money, percentages and conversions are worked out with `math-eval`, not guessed.

Still to come: voice and making pictures (they wait on Kernova's model API for speech and images), then
Telegram, WhatsApp, SMS and USSD. A code runner is left out on purpose: Kernova's `code-eval` runs code
with `node:vm`, which isn't safe for strangers' code on a public app.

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
- [lib/memory.ts](lib/memory.ts): reads and deletes a person's memories through the agent server,
  checking they're theirs.

## Deploy on Kernova Cloud

Set `SESSION_SECRET` (32 random characters or more) and `DATABASE_URL`. Kernova Cloud sets
`KERNOVA_APP_KEY` and `KERNOVA_MESSAGES_URL` itself, so sign-in codes go out by SMS.
