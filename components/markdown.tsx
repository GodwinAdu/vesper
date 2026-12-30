/**
 * The Markdown Vesper writes, as React elements: paragraphs, lists, code, bold, italics, links and
 * citations like [2], which link to their source. No HTML from the text is ever rendered: it's all text
 * nodes, and links are http or https only.
 */
import type { ReactNode } from 'react';
import { CodeBlock } from './code-block';

type Sources = Map<number, string>;

/** A drawing's line: ![what was asked for](/api/drawings/d_…) */
export const DRAWING_LINE = /^!\[([^\]\n]*)\]\((\/api\/drawings\/d_[a-f0-9]{32})\)\s*$/;

const safeHref = (url: string) => /^https?:\/\//i.test(url) ? url : null;

/** The numbered sources under an answer ("1. [Title](https://…)"), by number */
export function sourcesOf(text: string): Sources {
  const sources: Sources = new Map();
  const at = text.lastIndexOf('**Sources**');
  if (at < 0) return sources;
  for (const m of text.slice(at).matchAll(/^(\d{1,2})\. \[[^\]]*\]\((https?:\/\/[^\s)]+)\)\s*$/gm)) sources.set(Number(m[1]), m[2]);
  return sources;
}

const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\s][^*\n]*\*|(?<!\w)_[^_\n]+_(?!\w))|(\[[^\]\n]+\]\((?:https?:\/\/)[^\s)]+\))|((?:[\[【]\d{1,2}[\]】])+)|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g;

export function inline(text: string, sources: Sources, key = 'i'): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index! > last) out.push(text.slice(last, m.index));
    const k = `${key}-${n++}`;
    const [whole, code, bold, italic, link, cites, bare] = m;
    if (code) out.push(<code key={k} className="rounded bg-white/10 px-1 py-0.5 font-mono text-[0.9em]">{code.slice(1, -1)}</code>);
    else if (bold) out.push(<strong key={k} className="font-semibold">{inline(bold.slice(2, -2), sources, k)}</strong>);
    else if (italic) out.push(<em key={k}>{italic.slice(1, -1)}</em>);
    else if (link) {
      const [, label, url] = link.match(/^\[([^\]]+)\]\((.+)\)$/)!;
      const href = safeHref(url);
      out.push(href ? <a key={k} href={href} target="_blank" rel="noopener noreferrer nofollow" className="text-star underline decoration-star/40 underline-offset-2 hover:decoration-star">{label}</a> : whole);
    } else if (cites) {
      for (const c of cites.matchAll(/[\[【](\d{1,2})[\]】]/g)) {
        const href = sources.get(Number(c[1]));
        out.push(href
          ? <a key={`${k}-${c[1]}`} href={href} target="_blank" rel="noopener noreferrer nofollow" title={href} className="cite">{c[1]}</a>
          : `[${c[1]}]`);
      }
    } else if (bare) {
      out.push(<a key={k} href={bare} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-star underline decoration-star/40 underline-offset-2">{bare}</a>);
    }
    last = m.index! + whole.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** share: a shared chat's token, so its readers can open the drawings in it */
export function Markdown({ text, share }: { text: string; share?: string }) {
  const sources = sourcesOf(text);
  const blocks: ReactNode[] = [];
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let i = 0;
  let b = 0;
  while (i < lines.length) {
    const line = lines[i];
    const key = `b${b++}`;
    const fence = line.match(/^```\s*([\w+-]*)\s*$/);
    if (fence) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) code.push(lines[i++]);
      // Still being written while the answer streams: no Run until it's whole
      const closed = i < lines.length;
      i++;
      blocks.push(<CodeBlock key={key} code={code.join('\n')} lang={fence[1]} closed={closed} />);
      continue;
    }
    if (/^\s*([-*+]|\d{1,3}[.)])\s+/.test(line)) {
      const ordered = /^\s*\d/.test(line);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*+]|\d{1,3}[.)])\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*+]|\d{1,3}[.)])\s+/, ''));
      const List = ordered ? 'ol' : 'ul';
      blocks.push(
        <List key={key} className={`my-2 space-y-1 pl-6 ${ordered ? 'list-decimal' : 'list-disc'}`}>
          {items.map((item, n) => <li key={n}>{inline(item, sources, `${key}-${n}`)}</li>)}
        </List>,
      );
      continue;
    }
    // A picture Vesper drew (app/api/draw): only its own drawings' addresses, never another site's
    const drawing = line.match(DRAWING_LINE);
    if (drawing) {
      const src = share ? `${drawing[2]}?share=${encodeURIComponent(share)}` : drawing[2];
      blocks.push(
        <figure key={key} className="my-3">
          <a href={src} target="_blank" rel="noopener">
            <img src={src} alt={drawing[1]} loading="lazy" className="max-h-[512px] w-auto max-w-full rounded-xl border border-line" />
          </a>
          <figcaption className="mt-1.5 flex gap-3 text-xs text-mist">
            <span className="min-w-0 truncate">{drawing[1]}</span>
            <a href={src} download className="shrink-0 underline hover:text-text">Download</a>
          </figcaption>
        </figure>,
      );
      i++;
      continue;
    }
    const heading = line.match(/^#{1,4}\s+(.*)$/);
    if (heading) {
      blocks.push(<p key={key} className="mt-3 mb-1 font-semibold">{inline(heading[1], sources, key)}</p>);
      i++;
      continue;
    }
    if (!line.trim()) { i++; continue; }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^```/.test(lines[i]) && !/^\s*([-*+]|\d{1,3}[.)])\s+/.test(lines[i]) && !/^#{1,4}\s/.test(lines[i]) && !DRAWING_LINE.test(lines[i])) para.push(lines[i++]);
    blocks.push(
      <p key={key} className="my-2">
        {para.map((l, n) => <span key={n}>{n > 0 && <br />}{inline(l, sources, `${key}-${n}`)}</span>)}
      </p>,
    );
  }
  return <div className="answer">{blocks}</div>;
}
