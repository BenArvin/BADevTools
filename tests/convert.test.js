import test from 'node:test';
import assert from 'node:assert/strict';
import '../docs/tools/format/vendor/parsers.js';
import '../docs/tools/format/convert.js';

const convert = globalThis.BADevTools.convertSource;
const roundTrip = async value => JSON.parse(await convert('yaml', await convert('json', JSON.stringify(value))));

async function rejectsAt(kind, input, expected, start, length) {
  const text = input.replace(/\r\n?/g, '\n');
  await assert.rejects(convert(kind, input), err => {
    assert.match(err.message, expected);
    assert.equal(err.start, start);
    const prefix = text.slice(0, start);
    assert.equal(err.line, prefix.split('\n').length);
    assert.equal(err.column, start - prefix.lastIndexOf('\n'));
    assert.ok(Number.isInteger(err.end) && err.end >= start && err.end <= text.length);
    if (length !== undefined) assert.equal(err.end, start + length);
    return true;
  });
}

test('JSON produces block YAML; scalar types, nested collections and Unicode round-trip', async () => {
  const value = { name: '工具箱', enabled: true, empty: null, items: [{ note: '第一行\n\t第二行\n' }, [], {}], false: 'false', '<<': 'null' };
  const yaml = await convert('json', JSON.stringify(value));
  assert.match(yaml, /^name: /);
  assert.match(yaml, /\nitems:\n  - /);
  assert.deepEqual(globalThis.formatParsers.parseAllDocuments(yaml)[0].toJS(), value);
  assert.deepEqual(JSON.parse(await convert('yaml', yaml)), value);
  for (const v of [true, false, null, 0, 1.25, '', {}, [], '0001', 'yes', '  前导空格\n', '\ufeff开头', 'a\r\nb\u0000', '😀']) {
    assert.deepEqual(await roundTrip(v), v);
  }
});

test('YAML accepts comments, block scalars, omitted values, aliases and quoted keys', async () => {
  const yaml = '# 注释\r\nbase: &base\r\n  offline: true\r\n  text: |\r\n    第一行\r\n    第二行\r\ncopy: *base\r\nmaybe:\r\nother: {omitted}\r\n"1": "yes"\r\n';
  const result = await convert('yaml', yaml);
  const base = { offline: true, text: '第一行\n第二行\n' };
  assert.deepEqual(JSON.parse(result), { base, copy: base, maybe: null, other: { omitted: null }, 1: 'yes' });
  assert.ok(!result.includes('# 注释') && !result.includes('&base') && !result.includes('\r'));
  assert.equal(await convert('yaml', '---\nnull\n...'), 'null\n');
});

test('numeric tokens never pass through rounded Number output in either direction', async () => {
  const numbers = ['9007199254740993', '-0', '123456789012345678901234567890.012345678901234567890', '-1.00E+421', '1e-500'];
  const yaml = await convert('json', '[' + numbers.join(',') + ']');
  assert.deepEqual(yaml.trimEnd().split('\n'), numbers.map(n => '- ' + n));
  assert.equal(await convert('yaml', yaml), '[\n' + numbers.map(n => '  ' + n).join(',\n') + '\n]\n');
  assert.equal(await convert('yaml', '[+0001., .5, -00.00, 1.e003, 0x20000000000001, 0o10]'),
    '[\n  1,\n  0.5,\n  -0.00,\n  1e003,\n  9007199254740993,\n  8\n]\n');
});

test('property names and code-looking strings remain inert data', async () => {
  const value = JSON.parse('{"__proto__":{"__convertMarker":true},"constructor":"globalThis.__convertMarker=1","toString":"x","\\ufeffkey":"bom"}');
  assert.deepEqual(await roundTrip(value), value);
  assert.equal(globalThis.__convertMarker, undefined);
  assert.equal({}.__convertMarker, undefined);
});

test('strict JSON and duplicate keys identify the offending normalized source token', async () => {
  await rejectsAt('json', '{\r\n"a":1\r\n"b":2}', /JSON 语法/, 8, 3);
  await rejectsAt('json', '{"n":1,\r\n"\\u006e":2}', /键重复/, 8, 8);
  for (const [text, offset] of [['[1,]', 3], ['/*x*/true', 0], ['[01]', 2], ["{'x': 2}", 1], ['{', 1]]) {
    await rejectsAt('json', text, /JSON 语法/, offset);
  }
  await rejectsAt('json', ' \r\n', /请先输入/, 2, 0);
});

test('rejects YAML that cannot be represented without changing its meaning', async () => {
  for (const [text, expected, start] of [
    ['---\r\na\r\n---\r\nb', /一个 YAML 文档/, 6], ['a: 1\r\na: 2', /键重复/, 5],
    ['a: 0\n1: 2', /键必须是字符串/, 5], ['? [a, b]\n: 1', /键必须是字符串/, 2],
    ['a: .NaN', /非有限/, 3], ['a: -.Inf', /非有限/, 3], ['a: !!binary YQ==', /无法转换 YAML/, 3],
    ['x: !custom abc', /无法转换 YAML/, 3], ['%YAML 1.1\n---\nx: yes', /仅支持 YAML 1.2/, 0],
    ['<<: {a: 2}', /合并键/, 0], ['# only', /未找到 YAML 文档/, 6],
  ]) await rejectsAt('yaml', text, expected, start);
  assert.equal(await convert('yaml', '"<<": 1'), '{\n  "<<": 1\n}\n');
});

test('resolves aliases at their original source positions and rejects cycles or excessive expansion', async () => {
  const names = 'old: &v old\nuse: &snapshot [*v]\nnew: &v new\nagain: *snapshot\nlast: *v';
  assert.deepEqual(JSON.parse(await convert('yaml', names)), { old: 'old', use: ['old'], new: 'new', again: ['old'], last: 'new' });
  await rejectsAt('yaml', '&loop [*loop]', /循环引用/, 7, 5);
  await rejectsAt('yaml', 'key: *later', /前置锚点/, 5, 6);
  await rejectsAt('yaml', 'a: &key b\nb: 2\n*key : 3', /键重复/, 15, 4);
  const src = 'x: &x 0\nitems: [' + Array(101).fill('*x').join(', ') + ']';
  await rejectsAt('yaml', src, /展开次数过多/, src.lastIndexOf('*x'), 2);
});

test('rejects oversized alias output and overly deep data rather than truncating', async () => {
  const big = 'x: &x ' + 'a'.repeat(96 * 1024) + '\nitems: [' + Array(95).fill('*x').join(', ') + ']';
  await assert.rejects(convert('yaml', big), error => /大小限制/.test(error.message) && Number.isInteger(error.start));
  const deep = '['.repeat(130) + '0' + ']'.repeat(130);
  for (const kind of ['json', 'yaml']) await assert.rejects(convert(kind, deep), error => /嵌套过深/.test(error.message) && error.start > 0);
});
