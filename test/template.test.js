import assert from 'node:assert/strict';
import test from 'node:test';
import { SafeHtml } from '../src/core/html.js';
import { parseTemplate } from '../src/template/parse.js';
import { TemplateSet } from '../src/template/render.js';

/**
 * @param {string | Record<string, string>} source one template, or several by name with `main` first
 * @param {Record<string, unknown>} [data]
 */
function run(source, data = {}) {
  const files = typeof source === 'string' ? { main: source } : source;
  return new TemplateSet(Object.entries(files).map(([name, text]) => parseTemplate(name, text))).render('main', data);
}

test('values are escaped unless they are SafeHtml', () => {
  const data = { a: '<b>"x" & \'y\'</b>', b: new SafeHtml('<i>ok</i>'), n: 0, none: undefined };
  assert.equal(run('{{ a }}|{{ b }}|{{ n }}|{{ none }}', data), '&lt;b&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/b&gt;|<i>ok</i>|0|');
});

test('printed text is never read as a template', () => {
  assert.equal(run('{{ a }}', { a: '{{ secret }}' }), '{{ secret }}');
});

test('if, elsif, else and the operators', () => {
  const source = '{% if a and not b %}1{% elsif a == "x" or b != "y" %}2{% else %}3{% end %}';
  assert.equal(run(source, { a: 'x', b: '' }), '1');
  assert.equal(run(source, { a: 'x', b: 'y' }), '2');
  assert.equal(run(source, { a: '', b: 'z' }), '2');
  assert.equal(run(source, { a: '', b: 'y' }), '3');
  assert.equal(run('{% if (a or b) and c %}yes{% else %}no{% end %}', { a: 1, b: 0, c: [] }), 'no');
});

test('for, with the loop helper and an empty case', () => {
  const source = '{% for x in list %}{{ loop.number }}{{ x.n }}{% if not loop.last %},{% end %}{% else %}none{% end %}';
  assert.equal(run(source, { list: [{ n: 'a' }, { n: 'b' }] }), '1a,2b');
  assert.equal(run(source, { list: [] }), 'none');
});

test('a name from a loop does not leak out of it', () => {
  assert.throws(() => run('{% for x in list %}{% end %}{{ x }}', { list: [1] }), /nothing called "x"/);
});

test('include passes values, and layout wraps', () => {
  const files = {
    main: '{% layout "base" %}\n{% include "card" item=post.title %}',
    card: '[{{ item }}{{ site }}]',
    base: '<main>{{ content }}</main>',
  };
  assert.equal(run(files, { post: { title: 'T&' }, site: 'S' }), '<main>[T&amp;S]</main>');
});

test('filters', () => {
  assert.equal(run('{{ d | date }}', { d: '2026-03-09' }), '9 March 2026');
  assert.equal(run('{{ l | limit: 2 | length }}', { l: [1, 2, 3] }), '2');
  assert.equal(run('{{ a.b | default: "x" }}', { a: {} }), 'x');
});

test('a tag alone on its line takes the line with it', () => {
  assert.equal(run('a\n  {% if x %}  \n  b\n  {% end %}\nc\n{# note #}\nd', { x: 1 }), 'a\n  b\nc\nd');
  assert.equal(run('a {% if x %}b{% end %}\nc', { x: 1 }), 'a b\nc');
});

test('quotes may hold closing marks', () => {
  assert.equal(run('{{ "}}" }}{% if "%}" %}y{% end %}'), '}}y');
});

test('only own properties can be reached', () => {
  assert.equal(run('{{ a.constructor }}{{ a.x.__proto__ }}', { a: { x: 1 } }), '');
  assert.throws(() => run('{{ toString }}'), /nothing called "toString"/);
  assert.throws(() => run('{{ 1 | constructor }}'), /no filter called "constructor"/);
});

test('mistakes are reported with their place', () => {
  /** @type {[string, RegExp][]} */
  const cases = [
    ['ok\n  {{ nope }}', /^main\.html line 2, column 6: there is nothing called "nope" here$/],
    ['{% if x %}', /line 1, column 3: "if" is never closed/],
    ['{% for x in y %}{% else %}', /"for" is never closed/],
    ['{{ a', /"\{\{" is never closed with "\}\}"/],
    ['{% end %}', /"end" does not belong here/],
    ['{% loop %}', /there is no tag called "loop"/],
    ['{{ a b }}', /column 6: expected the end of the tag but found "b"/],
    ['{{ a $ }}', /column 6: did not expect "\$" here/],
    ['{{ }}', /expected a value but found the end of the tag/],
    ['{{ 1 | shout }}', /no filter called "shout"/],
    ['{{ 1 | date }}', /"date" needs a date/],
    ['{% include "gone" %}', /no template called "gone"/],
    ['{% include "main" %}', /keeps including itself/],
    ['x{% layout "main" %}', /"layout" must come before everything else/],
    ['{% for x in 5 %}{% end %}', /"for" needs a list/],
    ['{% if 1 %}{% end x %}', /expected the end of the tag but found "x"/],
  ];
  for (const [source, message] of cases) assert.throws(() => run(source), { name: 'TemplateError', message }, source);
  assert.throws(() => run('{{ a }}', { a: [] }), /this is a list, which cannot be printed/);
});
