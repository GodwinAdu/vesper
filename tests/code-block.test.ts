import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CodeBlock, runnable, sandboxPage } from '../components/code-block';
import { Markdown } from '../components/markdown';

describe('code runner', () => {
  it('walls the code off: no network by policy, and the code can only be a string, never markup', () => {
    const page = sandboxPage('console.log("</script><img src=x onerror=alert(1)>")', 'r1');
    expect(page).toContain(`content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:"`);
    // One script element: the code can't close it and start its own HTML
    expect(page.match(/<script>/g)).toHaveLength(1);
    expect(page.match(/<\/script>/g)).toHaveLength(1);
    // The markup in the code stays inside the script, as an escaped string
    expect(page.endsWith('</script>')).toBe(true);
    expect(page).toContain('<\\/script><img');
    expect(page).toContain('"r1"');
  });

  it('offers Run only for JavaScript, and only once the block is whole', () => {
    expect(runnable('js') && runnable('JavaScript') && !runnable('python') && !runnable('')).toBe(true);
    const html = (lang: string, closed: boolean) => renderToStaticMarkup(createElement(CodeBlock, { code: '1 + 1', lang, closed }));
    expect(html('js', true)).toContain('▶ Run');
    expect(html('js', false)).not.toContain('▶ Run');
    expect(html('python', true)).not.toContain('▶ Run');
    expect(renderToStaticMarkup(createElement(Markdown, { text: '```js\nconsole.log(1)\n```' }))).toContain('▶ Run');
    expect(renderToStaticMarkup(createElement(Markdown, { text: 'Here:\n```js\nconsole.log(1)' }))).not.toContain('▶ Run');
  });
});
