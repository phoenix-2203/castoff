import assert from 'node:assert/strict';
import { test } from 'node:test';
import { html, httpsUrl, link } from '../src/html.ts';

test('every value is escaped, unless it is a piece already', () => {
  const evil = `<script>alert("1")</script> & 'x'`;
  const piece = html`<b title="${evil}">${evil}</b>`;
  const safe = '&lt;script&gt;alert(&quot;1&quot;)&lt;/script&gt; &amp; &#39;x&#39;';
  assert.equal(piece.text, `<b title="${safe}">${safe}</b>`);
  assert.equal(html`<p>${[piece, 2, null, '<']}</p>`.text, `<p>${piece.text}2&lt;</p>`);
  assert.equal(html`${'a\u0000b\u202ec'}`.text, 'a b c');
});

test('only a plain https address becomes a link', () => {
  assert.equal(link('https://github.com/o/r/issues/1', 'bug')!.text, '<a href="https://github.com/o/r/issues/1">bug</a>');
  assert.equal(link('https://a.b/"><script>', '<')!.text, '<a href="https://a.b/%22%3E%3Cscript%3E">&lt;</a>');
  for (const address of ['javascript:alert(1)', ' JavaScript:alert(1)', 'http://a.b/', 'data:text/html,x', '//a.b', 'https://user:word@a.b/', '', null]) {
    assert.equal(link(address, 'x'), null, String(address));
  }
  assert.equal(httpsUrl('https://a.b'), 'https://a.b/');
});
