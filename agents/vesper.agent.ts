import { defineAgent } from '@kernova/framework';
import { builtInTool, fallbackModels, questionOf } from '../lib/agent-kit';
import { answer } from '../lib/vesper';

/**
 * Answers one question for one person. The web app calls it (lib/ask.ts) with the chat so far and the
 * mood. The agent server must stay private: whoever can call it can ask, and remember, as anyone.
 */
export default defineAgent({
  name: 'Vesper',
  description: 'Answers questions with what is happening now, and cites its sources',
  instructions: 'See lib/vesper.ts',
  tools: ['web-search', 'web-read', 'math-eval'],
  timeoutMs: 120_000,
  handler: async (ctx) => answer(questionOf(ctx), {
    model: ctx.model,
    useTool: builtInTool(ctx),
    remember: fact => ctx.remember(fact, ['vesper']),
    status: ctx.status,
    emit: ctx.emit,
    fallbackModels: fallbackModels(),
  }),
});
