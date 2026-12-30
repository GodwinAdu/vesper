/**
 * Vesper's Markdown as Telegram's HTML (bold, italics, code, links), in messages of at most 4096
 * characters. Citations like [2] become links to their source, as on the web.
 */

/** Telegram's most for one message, with room to spare for the tags */
const MOST_CHARS = 3800;

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const attr = (text: string) => escape(text).replace(/"/g, '&quot;');
const safeHref = (url: string) => (/^https?:\/\//i.test(url) ? url : null);

/** The numbered sources under an answer ("1. [Title](https://…)"), by number */
export function sourcesOf(text: string): Map<number, string> {
  const sources = new Map<number, string>();
  const at = text.lastIndexOf('**Sources**');
  if (at < 0) return sources;
  for (const m of text.slice(at).matchAll(/^(\d{1,2})\. \[[^\]]*\]\((https?:\/\/[^\s)]+)\)\s*$/gm)) sources.set(Number(m[1]), m[2]);
  return sources;
}

const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\s][^*\n]*\*|(?<!\w)_[^_\n]+_(?!\w))|(\[[^\]\n]+\]\((?:https?:\/\/)[^\s)]+\))|((?:[\[【]\d{1,2}[\]】])+)/g;

function inline(text: string, sources: Map<number, string>): string {
  let out = '';
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    out += escape(text.slice(last, m.index));
    const [whole, code, bold, italic, link, cites] = m;
    if (code) out += `<code>${escape(code.slice(1, -1))}</code>`;
    else if (bold) out += `<b>${inline(bold.slice(2, -2), sources)}</b>`;
    else if (italic) out += `<i>${escape(italic.slice(1, -1))}</i>`;
    else if (link) {
      const [, label, url] = link.match(/^\[([^\]]+)\]\((.+)\)$/)!;
      const href = safeHref(url);
      out += href ? `<a href="${attr(href)}">${escape(label)}</a>` : escape(whole);
    } else if (cites) {
      for (const c of cites.matchAll(/[\[【](\d{1,2})[\]】]/g)) {
        const href = sources.get(Number(c[1]));
        out += href ? `<a href="${attr(href)}">[${c[1]}]</a>` : `[${c[1]}]`;
      }
    }
    last = m.index! + whole.length;
  }
  return out + escape(text.slice(last));
}

/** One block of the answer (a paragraph, a list, a code block) as Telegram HTML */
function blockHtml(block: string, sources: Map<number, string>): string {
  const fence = block.match(/^```[\w+-]*\s*\n([\s\S]*?)\n?```\s*$/);
  if (fence) return `<pre>${escape(fence[1])}</pre>`;
  return block.split('\n').map(line => {
    const heading = line.match(/^#{1,4}\s+(.*)$/);
    if (heading) return `<b>${inline(heading[1], sources)}</b>`;
    const item = line.match(/^(\s*)[-*+]\s+(.*)$/);
    if (item) return `${item[1]}• ${inline(item[2], sources)}`;
    return inline(line, sources);
  }).join('\n');
}

/** The answer's blocks: paragraphs split at blank lines, code blocks kept whole */
function blocksOf(text: string): string[] {
  const blocks: string[] = [];
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let current: string[] = [];
  const flush = () => { if (current.some(l => l.trim())) blocks.push(current.join('\n').trim()); current = []; };
  for (let i = 0; i < lines.length; i++) {
    if (/^```/.test(lines[i])) {
      flush();
      const code = [lines[i]];
      while (++i < lines.length && !/^```\s*$/.test(lines[i])) code.push(lines[i]);
      code.push('```');
      blocks.push(code.join('\n'));
    } else if (!lines[i].trim()) flush();
    else current.push(lines[i]);
  }
  flush();
  return blocks;
}

/** A block too long for one message, cut at lines (or, for one long line, at spaces) */
function cut(html: string): string[] {
  if (html.length <= MOST_CHARS) return [html];
  if (html.startsWith('<pre>')) {
    const body = html.slice(5, -6);
    const parts: string[] = [];
    for (let at = 0; at < body.length; at += MOST_CHARS - 20) parts.push(`<pre>${body.slice(at, at + MOST_CHARS - 20)}</pre>`);
    return parts;
  }
  // Plain text cut at a space: a cut inside a tag would break it, so the tags go
  const plain = html.replace(/<[^>]+>/g, '');
  const parts: string[] = [];
  let rest = plain;
  while (rest.length > MOST_CHARS) {
    const at = rest.lastIndexOf(' ', MOST_CHARS);
    parts.push(rest.slice(0, at > MOST_CHARS / 2 ? at : MOST_CHARS));
    rest = rest.slice(at > MOST_CHARS / 2 ? at + 1 : MOST_CHARS);
  }
  return [...parts, rest];
}

/** An answer as Telegram messages, in order. Pictures Vesper drew are sent apart, so they're left out */
export function telegramMessages(text: string): string[] {
  const sources = sourcesOf(text);
  const messages: string[] = [];
  let current = '';
  for (const block of blocksOf(text)) {
    if (/^!\[[^\]\n]*\]\(\/api\/drawings\/[^)]+\)$/.test(block)) continue;
    for (const piece of cut(blockHtml(block, sources))) {
      if (current && current.length + piece.length + 2 > MOST_CHARS) { messages.push(current); current = ''; }
      current = current ? `${current}\n\n${piece}` : piece;
    }
  }
  if (current) messages.push(current);
  return messages;
}

export { escape as escapeHtml };
