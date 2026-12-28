import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import '../docs/tools/codec/md5.js';
import '../docs/tools/codec/codecs.js';

const { operations } = globalThis.BADevTools;

for (const [key, op] of Object.entries(operations)) {
  if (op.decode) {
    test(`${key}: examples in both directions`, () => {
      assert.equal(op.encode(op.sample[0]), op.sample[1]);
      assert.equal(op.decode(op.sample[1]), op.sample[0]);
    });
    test(`${key}: round trip without trimming input`, () => {
      const samples = ['', ' ', '\tA\nZ\u0000\u007f', '+ &=/%'];
      samples.push('中文 🦊\nCafe\u0301', '\uFEFFleading BOM', '界'.repeat(8200), '\\u4e2d &#x4E2D;');
      for (const text of samples) assert.equal(op.decode(op.encode(text)), text);
    });
  } else {
    test(`${key}: digest matches Node for empty, Unicode and block boundary inputs`, async () => {
      for (const text of ['', 'abc', '中文 🦊\n', ...[55, 56, 63, 64, 65, 128].map(n => 'a'.repeat(n))]) {
        assert.equal(await op.encode(text), createHash(key).update(text, 'utf8').digest('hex'));
      }
      assert.equal(op.decode, undefined);
    });
  }
}

test('Displayed digest lengths use the full hash, MD5 middle and SHA-1 prefixes', () => {
  for (const text of ['', 'abc', '中文']) {
    for (const key of ['md5', 'sha1']) {
      const full = createHash(key).update(text).digest('hex');
      const expected = key === 'md5' ? [full, full.slice(8, 24)] : [full, full.slice(0, 16), full.slice(0, 8)];
      const op = operations[key];
      const digest = op.encode(text);
      assert.deepEqual(op.lengths.map(([, start, end]) => digest.slice(start, end)), expected);
    }
  }
});

test('URL components preserve literal plus and reject malformed escapes', () => {
  assert.equal(operations.url.decode('a+b%20c'), 'a+b c');
  for (const s of ['%', '%zz', '%ff']) assert.throws(() => operations.url.decode(s), /URL/);
});

test('Base64 accepts omitted padding and line wrapping, rejects invalid data and non-text', () => {
  assert.equal(operations.base64.decode('5L2g\n5aW9IQ'), '你好!');
  for (const s of ['S!', 'Y', 'AA=A', 'QQ===', 'QR==']) assert.throws(() => operations.base64.decode(s), /Base64/);
  assert.throws(() => operations.base64.decode('/w=='), /UTF-8/);
});

test('ASCII escapes support Chinese, literal escapes, emoji and mixed text', () => {
  const { encode, decode } = operations.ascii;
  assert.equal(encode('中文A🦊'), '\\u4e2d\\u6587A\\ud83e\\udd8a');
  assert.equal(decode('A\\u4E2D\\u6587!'), 'A中文!');
  assert.equal(decode(encode('\\u6587')), '\\u6587');
  for (const s of ['\\u', '\\uPPP1', '\\u123']) assert.throws(() => decode(s), /Unicode/);
});

test('HTML character references preserve text and accept legacy surrogate pairs', () => {
  const { encode, decode } = operations.utf8;
  assert.equal(encode('中文A🦊'), '&#x4E2D;&#x6587;A&#x1F98A;');
  assert.equal(decode('&#X4e2d;&#x6587;A&#xD83E;&#xDD8A;'), '中文A🦊');
  for (const s of ['&#x;', '&#x110000;', '&#xZZZZ;', '&#x4E2D']) assert.throws(() => decode(s), /字符引用/);
  assert.equal(decode(encode('&#x4E2D; & ; 100%')), '&#x4E2D; & ; 100%');
});

test('Standard decimal ASCII remains available', () => {
  const { encode, decode } = operations.ascii.alternatives.decimal;
  assert.equal(encode('AB'), '65 66');
  assert.equal(decode(' 65\n\t66 '), 'AB');
  assert.throws(() => encode('你好'), /ASCII/);
  for (const s of ['128', '-1', '72ab', '7.2', '65,66']) assert.throws(() => decode(s), /ASCII/);
});

test('UTF-8 bytes support Chinese, compact and spaced hex, and reject malformed bytes', () => {
  const { encode, decode } = operations.utf8.alternatives.bytes;
  assert.equal(encode('中文'), 'e4 b8 ad e6 96 87');
  for (const s of ['E4BDA0', 'E4 BD\nA0']) assert.equal(decode(s), '你');
  for (const s of ['f', 'a b', 'G0', 'ff', 'c0 80', 'e4 bd']) assert.throws(() => decode(s));
});
