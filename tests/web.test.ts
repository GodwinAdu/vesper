import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Markdown, sourcesOf } from '../components/markdown';
import { readEvent } from '../lib/ask';
import { readSession, sessionValue } from '../lib/session';

describe("the agent server's stream", () => {
  it('reads text, status and errors, and skips pings and [DONE]', () => {
    expect(readEvent('data: {"choices":[{"delta":{"content":"Hi"}}]}')).toEqual([{ kind: 'text', text: 'Hi' }]);
    expect(readEvent('data: {"status":"Searching the web: x","tool":{"name":"web-search"}}')).toEqual([{ kind: 'status', text: 'Searching the web: x' }]);
    expect(readEvent('data: {"error":"boom"}')).toEqual([{ kind: 'error', message: 'boom' }]);
    for (const line of [':ping', 'data: [DONE]', 'data: not json', '', 'event: x']) expect(readEvent(line)).toEqual([]);
  });
});

describe('sessions', () => {
  it('trusts only a signed, unexpired cookie', () => {
    const value = sessionValue('u_1', 1_000);
    expect(readSession(value, 2_000)).toBe('u_1');
    expect(readSession(value.replace('u_1', 'u_2'), 2_000)).toBeNull();
    expect(readSession(value, 1_000 + 61 * 86_400_000)).toBeNull();
    for (const bad of [undefined, '', 'a.b', 'u_1.9999999999999.00']) expect(readSession(bad)).toBeNull();
  });
});

describe('Markdown', () => {
  const html = (text: string) => renderToStaticMarkup(createElement(Markdown, { text }));
  it('links citations to their sources', () => {
    const text = 'Up [1][2].\n\n**Sources**\n1. [One](https://a.example/1)\n2. [Two](https://b.example/2)';
    expect(sourcesOf(text).get(2)).toBe('https://b.example/2');
    expect(html(text)).toContain('<a href="https://a.example/1" target="_blank" rel="noopener noreferrer nofollow" title="https://a.example/1" class="cite">1</a>');
    expect(html('Up【2】.\n\n**Sources**\n2. [Two](https://b.example/2)')).toContain('class="cite">2</a>');
  });
  it('never renders HTML or unsafe links from the text', () => {
    const out = html('<img src=x onerror=alert(1)> [click](javascript:alert(1)) **<b>x</b>**');
    expect(out).not.toMatch(/<img|<b>|href="javascript/);
    expect(out).toContain('&lt;img');
  });
  it('renders code, lists and plain snake_case', () => {
    const out = html('Use `npm i`:\n\n```sh\nnpm i <x>\n```\n\n- one\n- two_three_four');
    expect(out).toContain('<code class="rounded bg-white/10 px-1 py-0.5 font-mono text-[0.9em]">npm i</code>');
    expect(out).toContain('<pre');
    expect(out).toContain('npm i &lt;x&gt;');
    expect(out).toContain('<li>two_three_four</li>');
  });
});
