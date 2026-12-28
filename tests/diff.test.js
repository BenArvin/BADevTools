import test from 'node:test';
import assert from 'node:assert/strict';
import '../docs/tools/diff/engine.js';

const { compareText } = globalThis.BADevTools;
const kinds = result => result.rows.map(row => row.kind);
const parts = side => side.parts.map(({ text, changed }) => [text, changed]);

function checkSides(result, original, modified) {
  assert.equal(typeof result.coarse, 'boolean');
  for (const [key, input] of [['left', original], ['right', modified]]) {
    const lines = input === '' ? [] : input.split(/\r\n|[\r\n]/);
    const sides = result.rows.map(row => row[key]).filter(Boolean);
    assert.equal(sides.length, lines.length);
    sides.forEach((side, i) => {
      assert.equal(side.number, i + 1);
      assert.equal(side.parts.map(p => p.text).join(''), lines[i]);
      for (const p of side.parts) assert.equal(typeof p.changed, 'boolean');
    });
  }
  for (const { kind, left, right } of result.rows) {
    if (kind === 'add') assert.equal(left, null);
    else if (kind === 'remove') assert.equal(right, null);
    else {
      assert.ok(left && right);
      const contents = side => side.parts.map(p => p.text).join('');
      assert.equal(kind, contents(left) === contents(right) ? 'equal' : 'change');
      assert.equal(left.parts.filter(p => !p.changed).map(p => p.text).join(''), right.parts.filter(p => !p.changed).map(p => p.text).join(''));
    }
  }
}

function compare(a, b) {
  const result = compareText(a, b);
  checkSides(result, a, b);
  return result;
}

test('空字符串没有行；空行、末尾换行和空白字符都保留', () => {
  assert.deepEqual(compare('', ''), { rows: [], coarse: false });
  assert.deepEqual(kinds(compare('', '\n')), ['add', 'add']);
  assert.deepEqual(kinds(compare('x\n\n', 'x\n')), ['equal', 'equal', 'remove']);
  assert.deepEqual(kinds(compare('x', 'x\n')), ['equal', 'add']);
  assert.deepEqual(kinds(compare('A\r\n\rB\r', 'A\n\nB\n')), Array(4).fill('equal'));
  const { rows } = compare('\t  A ', '\t A\t');
  assert.deepEqual(parts(rows[0].left), [['\t ', false], [' ', true], ['A', false], [' ', true]]);
  assert.deepEqual(parts(rows[0].right), [['\t A', false], ['\t', true]]);
});

test('多处行改动不影响中间的匹配行，重复行不导致后续整体错位', () => {
  const a = '开头\n重复\n甲\n重复\n乙\n尾部';
  const b = '开头\n新增\n重复\n甲\n重复\n尾部';
  assert.deepEqual(kinds(compare(a, b)), ['equal', 'add', 'equal', 'equal', 'equal', 'remove', 'equal']);
  assert.deepEqual(kinds(compare('a\nfoo 1\nb\nc\nbar 2\nd', 'a\nfoo A\nb\nc\nbar B\nd')), ['equal', 'change', 'equal', 'equal', 'change', 'equal']);
});

test('替换块中邻接的插入、删除行不会抢占更相似的修改行', () => {
  const a = '标题\n超时：10 秒\n地址：北京\n尾部';
  const b = '标题\n新增的标签\n超时：20 秒\n中间解释\n地址：上海\n尾部';
  assert.deepEqual(kinds(compare(a, b)), ['equal', 'add', 'change', 'add', 'change', 'equal']);
  assert.deepEqual(kinds(compare(b, a)), ['equal', 'remove', 'change', 'remove', 'change', 'equal']);
});

test('行内中文及不同 emoji 分开标记，保留共同的中间区间，不拆代理对', () => {
  const { rows, coarse } = compare('甲😀中段乙和尾', '甲😁中段丙和尾');
  assert.equal(coarse, false);
  assert.deepEqual(parts(rows[0].left), [['甲', false], ['😀', true], ['中段', false], ['乙', true], ['和尾', false]]);
  assert.deepEqual(parts(rows[0].right), [['甲', false], ['😁', true], ['中段', false], ['丙', true], ['和尾', false]]);
  assert.deepEqual(parts(compare('甲乙', '甲🔩乙').rows[0].left), [['甲乙', false]]);
});

test('内容当作纯文本处理，空行与缺少对应行的占位不混淆', () => {
  const { rows } = compare('<b>1</b>\n\nend', '<b>2</b>\nend');
  assert.deepEqual(rows[1], { kind: 'remove', left: { number: 2, parts: [{ text: '', changed: true }] }, right: null });
  assert.deepEqual(parts(rows[0].left), [['<b>', false], ['1', true], ['</b>', false]]);
});

test('长文本中的稀疏插入和删除仍然精确，无需分配行数平方的表', () => {
  const a = Array.from({ length: 10_000 }, (_, i) => `第 ${i} 行`);
  const b = a.slice(); b.splice(8_000, 1); b.splice(1_000, 0, '插入文本');
  const result = compare(a.join('\n'), b.join('\n'));
  assert.equal(result.coarse, false);
  assert.deepEqual(result.rows.filter(row => row.kind !== 'equal').map(row => [row.kind, row.left?.number, row.right?.number]), [['add', undefined, 1_001], ['remove', 8_001, undefined]]);
});

test('密集改动、超长行和全局行内预算耗尽时显式降级，但两侧均可完整还原', () => {
  const a = Array.from({ length: 1_200 }, (_, i) => `左${i}`);
  const b = Array.from({ length: 1_200 }, (_, i) => `右${i}`);
  const dense = compare(['起点', ...a, '终点'].join('\n'), ['起点', ...b, '终点'].join('\n'));
  assert.equal(dense.coarse, true);
  assert.equal(dense.rows[0].kind, 'equal'); assert.equal(dense.rows.at(-1).kind, 'equal');
  assert.equal(compare('甲'.repeat(40_000), '乙'.repeat(40_000)).coarse, true);
  const left = Array(100).fill('甲'.repeat(100)).join('\n'), right = Array(100).fill('乙'.repeat(100)).join('\n');
  assert.equal(compare(left, right).coarse, true);
});

// Independent, small quadratic oracle for the maximum number of preserved lines or characters.
function lcsLength(a, b) {
  let prev = Array(b.length + 1).fill(0);
  for (const item of a) {
    const curr = [0];
    for (let j = 0; j < b.length; j++) curr.push(item === b[j] ? prev[j] + 1 : Math.max(prev[j + 1], curr[j]));
    prev = curr;
  }
  return prev[b.length];
}

test('小型重复序列穷举：行对齐和行内标志都保留最长公共子序列', () => {
  const words = [''];
  for (let n = 1; n < 5; n++) for (let i = 0; i < 2 ** n; i++) words.push(i.toString(2).padStart(n, '0'));
  for (const a of words) for (const b of words) {
    const expected = lcsLength(a, b);
    const lines = compare([...a].join('\n'), [...b].join('\n'));
    assert.equal(lines.coarse, false);
    assert.equal(lines.rows.filter(row => row.kind === 'equal').length, expected);
    const { rows } = compare(a, b);
    assert.equal(rows[0]?.left?.parts.filter(p => !p.changed).map(p => p.text).join('').length ?? 0, expected);
  }
});
