import test from 'node:test';
import assert from 'node:assert/strict';
import '../docs/tools/codec/md5.js';
import '../docs/tools/codec/codecs.js';
import '../docs/tools/codec/literals.js';

const { 'oc-string': oc, 'js-string': js } = globalThis.BADevTools.operations;
const single = js.alternatives.single;
const r = String.raw;

function syntaxAt(op, literal, offset, direction = 'decode') {
  assert.throws(() => op[direction](literal), e => e instanceof SyntaxError && e.offset === offset,
    `${direction}: ${JSON.stringify(literal)} should fail at UTF-16 offset ${offset}`);
}

for (const [label, op] of [['OC', oc], ['JS', js], ['JS (single)', single]]) {
  test(`${label}: samples match in both directions`, () => {
    assert.equal(op.encode(op.sample[0]), op.sample[1]);
    assert.equal(op.decode(op.sample[1]), op.sample[0]);
  });

  test(`${label}: preserve whitespace, escapes, Unicode and controls`, () => {
    const controls = Array.from({ length: 32 }, (_, i) => String.fromCharCode(i) + '7').join('');
    for (const raw of ['', '  \r\n\t', controls, 'A\x7f\u2028\u2029\uFEFF', '🦊中文e\u0301', ' " \' ` ${name} \\ \\n \\u1234 ']) {
      const literal = op.encode(raw);
      assert.doesNotMatch(literal, /[\u0000-\u001f\u007f\u2028\u2029]/);
      assert.equal(op.decode(literal), raw);
    }
  });
}

test('JS: selectors control encoding but accept both quote styles', () => {
  const raw = `He said "it's OK"`;
  assert.equal(js.encode(raw), r`"He said \"it's OK\""`);
  assert.equal(single.encode(raw), r`'He said "it\'s OK"'`);
  assert.equal(js.decode(single.encode(raw)), raw);
  assert.equal(single.decode(js.encode(raw)), raw);
  assert.equal(js.decode(r`const greeting = '\u{1F98A}\u4e2d\x21\/\0';`), '🦊中!/\0');
  assert.equal(js.decode(r`$name = "\ud83e\udd8a"`), '🦊');
  assert.equal(js.encode('\ud800'), r`"\ud800"`);
  assert.equal(js.decode(r`"\ud800"`), '\ud800');
});

test('JS: static multiline template literals and escaped physical lines', () => {
  assert.equal(js.decode('`A\r\nB\rC\\` \\${literal}`'), 'A\nB\nC` ${literal}');
  assert.equal(js.decode('var out = "A\\\r\nB";'), 'AB');
  assert.equal(js.decode("'a${x}'"), 'a${x}');
});

test('OC: NSString declarations, adjacent literals, Unicode and UTF-8 byte escapes', () => {
  assert.equal(oc.decode('  NSString * const msg = @"首行\\n"\n @"次行" "末尾";\n'), '首行\n次行末尾');
  assert.equal(oc.decode(r`value = @"\u4e2d\U0001f98a\a\?\0\101";`), '中🦊\x07?\0A');
  assert.equal(oc.decode(r`@"\xe4" @"\270\255"`), '中');
  assert.equal(oc.decode(r`@"\xEF\xBB\xBF"`), '\uFEFF');
  assert.equal(oc.decode('@"one\\\ntwo\\\r\nthree"'), 'onetwothree');
});

test('JS: syntax failures locate malformed escapes, trailing code and interpolation', () => {
  for (const [literal, pos] of [
    ['\nlet a = "🦊\\xG0";', 12], [r`"\u{}"`, 1], [r`'\u{110000}'`, 1], [r`'\u{123'`, 1],
    [r`"\u123"`, 1], [r`"\01"`, 1], [r`'\w'`, 1], ['"a\nb"', 2], ['"unfinished', 11],
    ['"a\\', 2], ["'🦊' + compute()", 5], ['"a"; run()', 5], ['`🦊${run()}`', 3],
    ['let x = f("a")', 8], ['"a" "b"', 4], ['', 0],
  ]) syntaxAt(js, literal, pos);
});

test('OC: syntax failures locate malformed bytes, scalars and expressions', () => {
  for (const [literal, pos] of [
    ['\t"no prefix"', 1], ['@\'bad\'', 1], ['@"x\ny"', 3], ['@"🦊" + name', 6],
    ['@"a"; @"b"', 6], ['NSString *s = make();', 14], [r`@"\U00110000"`, 2],
    [r`@"\uD800"`, 2], [r`@"\xZ"`, 2], [r`@"\x100"`, 2], [r`@"\400"`, 2],
    [r`@"\xE4\xB8"`, 2], [r`@"\xff"`, 2], ['@"🦊\ud800"', 4],
  ]) syntaxAt(oc, literal, pos);
  syntaxAt(oc, '🦊\udfff', 2, 'encode');
});
