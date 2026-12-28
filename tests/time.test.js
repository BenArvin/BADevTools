import test from 'node:test';
import assert from 'node:assert/strict';
import '../docs/tools/timestamp/time.js';

const { toDateTime, toTimestamp, timestampResult } = globalThis.BADevTools.time;

for (const [unit, stamp, iso] of [
  ['s', '0', '1970-01-01T00:00:00Z'],
  ['s', '1704067200', '2024-01-01T00:00:00Z'],
  ['ms', '1704067200123', '2024-01-01T00:00:00.123Z'],
  ['s', '-1', '1969-12-31T23:59:59Z'],
  ['ms', '-1', '1969-12-31T23:59:59.999Z'],
  ['ms', '1', '1970-01-01T00:00:00.001Z'],
]) {
  test(`${unit}: ${stamp} round trips exactly`, () => {
    assert.equal(toDateTime(stamp, unit, 'Z'), iso);
    assert.equal(toTimestamp(iso, unit, '+08:00'), stamp);
  });
}

test('Selected offset handles day rollover; explicit offset overrides selection', () => {
  assert.equal(toDateTime('0', 's', '+08:00'), '1970-01-01T08:00:00+08:00');
  assert.equal(toTimestamp('1970-01-01 08:00:00', 's', '+08:00'), '0');
  assert.equal(toTimestamp('1969-12-31 18:30:00-05:30', 's', '+08:00'), '0');
  assert.equal(toTimestamp('1970-01-01T00:00:00.1z', 'ms', '+08:00'), '100');
});

test('Interactive output units floor fractions and report rounding', () => {
  const input = '2024-01-01T00:00:00.123Z';
  assert.deepEqual(timestampResult(input, 's', 'Z'), { value: '1704067200', rounded: true });
  assert.deepEqual(timestampResult(input, 'ms', 'Z'), { value: '1704067200123', rounded: false });
  assert.deepEqual(timestampResult('1969-12-31T23:59:59.999Z', 's', 'Z'), { value: '-1', rounded: true });
});

test('Only seconds and milliseconds are supported', () => {
  assert.throws(() => toDateTime('1', 'ns', 'Z'), /秒或毫秒/);
  assert.throws(() => toTimestamp('1970-01-01T00:00:00Z', 'ns', 'Z'), /秒或毫秒/);
  assert.throws(() => toTimestamp('1970-01-01T00:00:00.001Z', 's', 'Z'), /单位/);
  for (const unit of ['s', 'ms']) assert.throws(() => timestampResult('1970-01-01T00:00:00.0001Z', unit, 'Z'), /1–3/);
});

test('Calendar validation, range, leap years and fractions', () => {
  for (const src of ['0000-01-01T00:00:00.000Z', '0099-01-01T00:00:00.000Z', '2000-02-29T00:00:00.001Z', '9999-12-31T23:59:59.999Z']) {
    assert.equal(toDateTime(toTimestamp(src, 'ms', 'Z'), 'ms', 'Z'), src);
  }
  for (const src of ['', '1900-02-29 00:00:00', '2024-04-31T00:00:00', '2024-01-01T24:00:00Z', '2024-01-01T00:00:00+08:60']) {
    assert.throws(() => toTimestamp(src, 'ms', 'Z'));
  }
  for (const src of ['', '1e9', '1.1', '0xff', '253402300800000', '-62167219200001', '9007199254740993']) assert.throws(() => toDateTime(src, 'ms', 'Z'));
});
