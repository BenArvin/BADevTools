import test from 'node:test';
import assert from 'node:assert/strict';
import '../docs/tools/format/vendor/standalone.js';
import '../docs/tools/format/vendor/plugins/babel.js';
import '../docs/tools/format/vendor/plugins/estree.js';
import '../docs/tools/format/vendor/plugins/html.js';
import '../docs/tools/format/vendor/plugins/yaml.js';
import '../docs/tools/format/vendor/parsers.js';
import '../docs/tools/format/vendor/terser.js';
import '../docs/tools/format/engine.js';

const format = globalThis.BADevTools.formatSource;
const minify = (kind, source) => format(kind, source, 'minify');

test('JSON minification preserves literals, escapes, duplicate keys and spaces in strings', async () => {
  const source = '{\n "n": 9007199254740993, "n": 1e400, "s": "a  b\\n\\\"\\u4e2d"\n}';
  assert.equal(await minify('json', source), '{"n":9007199254740993,"n":1e400,"s":"a  b\\n\\\"\\u4e2d"}');
});

test('JS minification handles ASI, regex and templates without renaming identifiers or executing code', async () => {
  const src = '/* ordinary */\nfunction resultName() { return\n /a b/.test(`x  y`); }\nglobalThis.__minifySentinel = 1;';
  const out = await minify('js', src);
  assert.match(out, /function resultName\(\)\{return;/);
  assert.ok(out.includes('/a b/') && out.includes('x  y') && !out.includes('ordinary'));
  assert.equal(globalThis.__minifySentinel, undefined);
  assert.equal(await minify('js', '// only a comment'), '');
  assert.equal(await minify('js', 'const enabled = true;'), 'const enabled=!0;');
});

test('HTML minification preserves inline separation, quoted attributes, raw text and special comments', async () => {
  const raw = '<pre> a\n  b </pre><textarea> a  b </textarea><script>let s=" a  b ";</script><style>pre { white-space: pre; }</style>';
  const src = '<main\n title\n = "a >  b"  >\n  <p><b>A</b> <i>B</i></p>\n  <!-- ordinary -->\n  ' + raw + '<!--[if IE]>legacy<![endif]-->\n</main>';
  const out = await minify('html', src);
  assert.ok(out.length < src.length);
  assert.ok(out.startsWith('<main title="a >  b"><p>'));
  assert.ok(out.includes('<b>A</b> <i>B</i>') && out.includes(raw) && out.includes('<!--[if IE]'));
  assert.ok(!out.includes('ordinary'));
  assert.equal(await minify('html', out), out);
});

test('HTML removes multiline indentation inside normal text but preserves inline boundaries and protected whitespace', async () => {
  const input = '<main>\n  <p>\n    Hello   world\n    <em> Alice </em>\n    and&nbsp;Bob!\n  </p>\n  <div style="white-space: pre-wrap">a  b\n  c</div>\n</main>';
  const output = '<main><p>Hello world <em> Alice </em> and&nbsp;Bob!</p><div style="white-space: pre-wrap">a  b\n  c</div></main>';
  assert.equal(await minify('html', input), output);
  assert.equal(await minify('html', output), output);
  assert.equal(await minify('html', '<p>\n<!-- note --> one <!-- note --> two </p>'), '<p>one two</p>');
});

test('Minifiers retain source error locations and do not expose YAML compression', async () => {
  for (const [kind, bad, line, column] of [['json', '{\n"a":1\n"b":2}', 3, 1], ['js', 'let x=1;\nconst b = ;', 2, 11], ['html', '<main>\n<span></main>', 2, 7]]) {
    await assert.rejects(minify(kind, bad), e => e.line === line && e.column === column && Number.isInteger(e.start));
  }
  await assert.rejects(minify('yaml', 'a: 1'), /不支持压缩/);
});

test('JSON formatting preserves numeric tokens, escapes and duplicate keys', async () => {
  const raw = '{"n":9007199254740993,"n":1e400,"s":"\\u4e2d"}';
  assert.equal(await format('json', raw), '{\n  "n": 9007199254740993,\n  "n": 1e400,\n  "s": "\\u4e2d"\n}\n');
});
for (const [kind, input, line, column] of [
  ['json', '{\r\n  "a": 1\r\n  "b": 2}', 3, 3],
  ['json', '{"a":1,}', 1, 8],
  ['json', '{\n"a": 1\n', 3, 1],
  ['yaml', 'name: first\nname: second', 2, 1],
  ['yaml', 'items:\n  - one\n bad: x', 3, 1],
  ['js', 'const first = 1;\nconst second = ;', 2, 16],
  ['html', '<main>\n<span></main>', 2, 7],
  ['html', '<main>\n<p>text</p>', 1, 1],
]) {
  test(`${kind}: error in ${JSON.stringify(input)} at ${line}:${column}`, async () => {
    const normalized = input.replace(/\r\n/g, '\n');
    await assert.rejects(format(kind, input), e => {
      assert.equal(e.line, line); assert.equal(e.column, column);
      assert.equal(e.start, normalized.split('\n').slice(0, line - 1).reduce((n, s) => n + s.length + 1, 0) + column - 1);
      assert.ok(e.end >= e.start && e.end <= normalized.length);
      return true;
    });
  });
}

test('Strict JSON rejects comments, single quotes and unquoted keys', async () => {
  for (const input of ['/*x*/true', "{'x':1}", '{x: 1}']) await assert.rejects(format('json', input), e => Number.isInteger(e.start));
});
test('YAML preserves comments, anchors, aliases and block scalars', async () => {
  const source = '# 配置\nbase: &base {n: 2,v: yes}\ncopy: *base\ns: |\n  a\n  b\n';
  const formatted = await format('yaml', source);
  for (const content of ['# 配置', '&base', '*base', '  a\n  b']) assert.ok(formatted.includes(content));
  assert.equal(await format('yaml', formatted), formatted);
});
test('JS and HTML remain inert and are idempotent', async () => {
  const code = 'globalThis.__formatSentinel=1;const f=(x)=>`你好${x}`';
  for (const [kind, input] of [['js', code], ['html', `<main><script>${code}</script><ul><li>1<li>2</ul><br></main>`]]) {
    const formatted = await format(kind, input);
    assert.notEqual(formatted.trim(), input);
    assert.equal(await format(kind, formatted), formatted);
    assert.equal(globalThis.__formatSentinel, undefined);
  }
});
