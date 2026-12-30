/** What Vesper's agents share: the question from a request, Kernova's tools, and the models to fall back on */
import type { AgentContext } from '@kernova/framework';
import { clip, isChannel, isMood, type ChatLine, type Question } from './vesper';

/** Another free profile when a call fails: a model's broken tool call shouldn't end the answer */
export const fallbackModels = () =>
  (process.env.VESPER_FALLBACK_MODELS ?? 'free:smart,free:fast').split(',').map(m => m.trim()).filter(Boolean);

/** Kernova keeps its built-in tools under a longer name than agents list them by */
export const builtInTool = (ctx: AgentContext) => (name: string, params: Record<string, unknown>) =>
  ctx.useTool(`_kernova_built-in-tools_${name}`, params);

/** The question as the web app sends it: the chat so far, the mood, and what a picture showed */
export function questionOf(ctx: AgentContext): Question {
  if (!ctx.user?.id) throw new Error('Whose question? Send user.id');
  const history = Array.isArray(ctx.data.history) ? (ctx.data.history as ChatLine[]) : [];
  const picture = typeof ctx.data.picture === 'string' && ctx.data.picture.trim() ? clip(ctx.data.picture.trim(), 2000) : undefined;
  const channel = isChannel(ctx.data.channel) ? ctx.data.channel : 'web';
  return { question: ctx.input, history, mood: isMood(ctx.data.mood) ? ctx.data.mood : 'fun', memories: ctx.memories, now: new Date(), picture, channel };
}
