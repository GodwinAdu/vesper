import { defineAgent } from '@kernova/framework';
import { builtInTool, fallbackModels, questionOf } from '../lib/agent-kit';
import { research } from '../lib/research';

/** Deep research: plans a few searches, reads the best pages, and writes a short cited report (lib/research.ts) */
export default defineAgent({
  name: 'Research',
  description: 'Researches a question across several searches and pages, and writes a short report with sources',
  instructions: 'See lib/research.ts',
  tools: ['web-search', 'web-read'],
  timeoutMs: 300_000,
  handler: async (ctx) => research(questionOf(ctx), {
    model: ctx.model,
    useTool: builtInTool(ctx),
    status: ctx.status,
    emit: ctx.emit,
    fallbackModels: fallbackModels(),
  }),
});
