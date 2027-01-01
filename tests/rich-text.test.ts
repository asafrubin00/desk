import { expect, test } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RichText } from '@/components/RichText';
import { fromDoc, plainDoc, plainText, safeLink, toDoc } from '@/lib/rich-text';

const show = (text: string, rich?: boolean) => renderToStaticMarkup(createElement(RichText, { text, rich }));

test('formatting survives being saved and opened', () => {
  const s = '# Title\n## Heading\n> quote\n**bold** and *slanted* <u>under</u> ~~gone~~ [site](https://a.example)\n- [ ] to do\n- [x] done\n- one\n  - under one\n1. first';
  expect(fromDoc(toDoc(s))).toBe(s);
});
test('older answers keep every character, and open and close unchanged', () => {
  const old = 'EPS 2*3*4, **not bold**\n\n- a dash\n• Revenue grew 12% [1]\n# 1 in its market <u>';
  expect(plainDoc(old).content!.every((n) => n.type === 'paragraph')).toBe(true);
  expect(toDoc(fromDoc(plainDoc(old)))).toEqual(plainDoc(old));
  expect(show(old)).toContain('<p>EPS 2*3*4, **not bold**</p>');
});
test('the review shows formatting, and never markup from the text', () => {
  expect(show('**bold** <script>x</script>\n- [x] done', true)).toMatch(/<strong>bold<\/strong> &lt;script&gt;.*checked/);
  expect(show('[x](javascript:alert(1))', true)).not.toContain('<a');
  expect(safeLink('javascript:alert(1)')).toBe(false);
  expect(plainText('**bold**\n- one')).toBe('bold\n• one');
});
