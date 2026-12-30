import { defineConfig } from '@kernova/framework/config';

// VESPER_MODEL picks the model, like "openai:gpt-4o" with OPENAI_API_KEY. Without it, Kernova's free
// models answer, Groq's first when GROQ_API_KEY is set: they're fast and cost nothing
const [provider, ...name] = (process.env.VESPER_MODEL || 'free:tools').split(':');
const database = process.env.DATABASE_URL;

export default defineConfig({
  name: 'vesper',
  model: { provider: provider as 'free', model: name.join(':') },
  // What Vesper remembers about each person: theirs alone, and they can read and delete it (lib/memory.ts).
  // The conversation itself is kept by the web app (lib/chats.ts) and sent with each question
  memory: {
    provider: database ? 'postgres' : 'sqlite',
    ...(database && { url: database }),
    autoRecall: true,
    autoSave: true,
    shared: false,
    contextMessages: 0,
  },
  // Every question comes through the web app, so this is a limit for everyone together
  // models: the model API at /models/v1 (needs KERNOVA_API_KEY like the agents), for listening, reading aloud and
  // drawing (lib/media.ts) with whichever of the app's providers can do each one
  gateway: { cors: [], rateLimit: { requests: 600, window: '1m' }, models: true },
  app: { framework: 'next', port: 3000 },
});
