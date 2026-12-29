import { defineAgent } from '@kernova/framework';
import { answer, isMood, type ChatLine } from '../lib/vesper';

/**
 * Answers one question for one person. The web app calls it (lib/ask.ts) with the chat so far and the
 * mood. The agent server must stay private: whoever can call it can ask, and remember, as anyone.
 */
export default defineAgent({
  name: 'Vesper',
  description: 'Answers questions with what is happening now, and cites its sources',
  instructions: 'See lib/vesper.ts',
  tools: ['web-search', 'web-read'],
  timeoutMs: 120_000,
  handler: async (ctx) => {
    if (!ctx.user?.id) throw new Error('Whose question? Send user.id');
    const history = Array.isArray(ctx.data.history) ? (ctx.data.history as ChatLine[]) : [];
    return answer(
      { question: ctx.input, history, mood: isMood(ctx.data.mood) ? ctx.data.mood : 'fun', memories: ctx.memories, now: new Date() },
      {
        model: ctx.model,
        // Kernova keeps its built-in tools under a longer name than agents list them by
        useTool: (name, params) => ctx.useTool(`_kernova_built-in-tools_${name}`, params),
        remember: fact => ctx.remember(fact, ['vesper']),
        status: ctx.status,
        emit: ctx.emit,
        // Another free profile when a step fails: a model's broken tool call shouldn't end the answer
        fallbackModels: (process.env.VESPER_FALLBACK_MODELS ?? 'free:smart,free:fast').split(',').map(m => m.trim()).filter(Boolean),
      },
    );
  },
});
