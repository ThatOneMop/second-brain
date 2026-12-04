import test from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown } from '../web-app/js/markdown.js';

test('escapes html', () => {
  assert.equal(renderMarkdown('<img src=x onerror=alert(1)>'), '<p>&lt;img src=x onerror=alert(1)&gt;</p>');
});
test('bold, italic, inline code', () => {
  assert.equal(renderMarkdown('**Top 3** and *soon* and `x<y`'), '<p><b>Top 3</b> and <i>soon</i> and <code>x&lt;y</code></p>');
});
test('lists: bullets and numbered', () => {
  assert.equal(renderMarkdown('- a\n- b'), '<ul><li>a</li><li>b</li></ul>');
  assert.equal(renderMarkdown('1. a\n2. b'), '<ol><li>a</li><li>b</li></ol>');
});
test('headings and code blocks', () => {
  assert.match(renderMarkdown('## Title'), /<h4 class="md-h">Title<\/h4>/);
  assert.equal(renderMarkdown('```\n<b>x</b>\n```'), '<pre class="md-code"><code>&lt;b&gt;x&lt;/b&gt;</code></pre>');
});
test('citations become buttons', () => {
  const h = renderMarkdown('see [1]', [{ id: 'd1', title: 'Note' }]);
  assert.match(h, /<button type="button" class="cite" data-id="d1"/);
  assert.equal(renderMarkdown('see [7]', []), '<p>see [7]</p>');
});
test('paragraphs split on blank lines; single newline is a line break', () => {
  assert.equal(renderMarkdown('a\nb\n\nc'), '<p>a<br>b</p><p>c</p>');
});
