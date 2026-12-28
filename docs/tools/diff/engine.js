'use strict';

(() => {
  // Count frontier entries and comparisons, not milliseconds: the result is deterministic.
  const lineBudget = 400_000, characterBudget = 600_000, pairingBudget = 20_000;
  const maxInlineLength = 32_768;

  function fromInsertion(previous, d, i) {
    return i === 0 || (i < d && previous[i - 1] < previous[i]);
  }

  // Bounded Myers search. Each depth stores only its d + 1 reachable diagonals.
  // Return equal runs in reverse order, or null before unbounded work/allocation.
  function middleRuns(a, b, start, n, m, budget) {
    const trace = [];
    for (let d = 0; d <= n + m; d++) {
      if (budget.left < d + 1) return null;
      budget.left -= d + 1;
      const frontier = new Int32Array(d + 1), previous = trace[d - 1];
      for (let i = 0; i <= d; i++) {
        let x = d === 0 ? 0 : fromInsertion(previous, d, i) ? previous[i] : previous[i - 1] + 1;
        let y = x - (2 * i - d);
        while (x < n && y < m && a[start + x] === b[start + y]) {
          if (budget.left-- <= 0) return null;
          x++; y++;
        }
        frontier[i] = x;
        if (x !== n || y !== m) continue;
        const runs = [];
        for (let depth = d; depth > 0; depth--) {
          const k = x - y, index = (k + depth) / 2, prev = trace[depth - 1];
          const insert = fromInsertion(prev, depth, index);
          const prevX = prev[insert ? index : index - 1], prevY = prevX - (insert ? k + 1 : k - 1);
          const runLength = x - prevX - (insert ? 0 : 1);
          if (runLength) runs.push([start + x - runLength, start + y - runLength, runLength]);
          x = prevX; y = prevY;
        }
        return runs; // The common prefix was already removed before the search.
      }
      trace.push(frontier);
    }
    return null;
  }

  // Emit half-open index ranges instead of one intermediate object per character.
  function visitRanges(a, b, budget, equal, gap) {
    let start = 0, endA = a.length, endB = b.length;
    while (start < endA && start < endB && a[start] === b[start]) start++;
    while (start < endA && start < endB && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
    if (start) equal(0, 0, start);
    const runs = start < endA && start < endB ? middleRuns(a, b, start, endA - start, endB - start, budget) : [];
    let i = start, j = start;
    if (runs) {
      for (let r = runs.length - 1; r >= 0; r--) {
        const [x, y, length] = runs[r];
        if (i < x || j < y) gap(i, x, j, y, false);
        equal(x, y, length);
        i = x + length; j = y + length;
      }
    }
    if (i < endA || j < endB) gap(i, endA, j, endB, runs === null);
    if (endA < a.length) equal(endA, endB, a.length - endA);
    return runs === null;
  }

  function line(number, text, changed) {
    return { number, parts: [{ text, changed }] };
  }

  // Among candidate line pairs, prefer shared beginnings/endings over pairing
  // an inserted heading with the following edited line. Bound work per candidate.
  function similarity(a, b) {
    const length = Math.min(a.length, b.length), window = Math.min(64, length);
    let prefix = 0, suffix = 0;
    while (prefix < window && a[prefix] === b[prefix]) prefix++;
    while (suffix < window && prefix + suffix < length && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix++;
    return (prefix + suffix) / Math.max(1, a.length + b.length);
  }

  function compareText(original, modified) {
    const split = text => text === '' ? [] : text.split(/\r\n|\r|\n/);
    const a = split(original), b = split(modified), rows = [];
    const chars = { left: characterBudget };
    let coarse = false, pairWork = pairingBudget;

    function same(i, j, length) {
      for (let k = 0; k < length; k++) rows.push({ kind: 'equal', left: line(i + k + 1, a[i + k], false), right: line(j + k + 1, b[j + k], false) });
    }
    function add(j) { rows.push({ kind: 'add', left: null, right: line(j + 1, b[j], true) }); }
    function remove(i) { rows.push({ kind: 'remove', left: line(i + 1, a[i], true), right: null }); }

    function change(i, j) {
      if (a[i] === b[j]) { same(i, j, 1); return; }
      const left = line(i + 1, a[i], true), right = line(j + 1, b[j], true);
      rows.push({ kind: 'change', left, right });
      if (!a[i] || !b[j]) return;
      if (Math.max(a[i].length, b[j].length) > maxInlineLength || chars.left <= 0) { coarse = true; return; }
      const oldChars = Array.from(a[i]), newChars = Array.from(b[j]); // Unicode code points, not UTF-16 halves.
      left.parts = []; right.parts = [];
      function append(parts, text, changed) {
        if (!text) return;
        const last = parts[parts.length - 1];
        if (last && last.changed === changed) last.text += text;
        else parts.push({ text, changed });
      }
      const limited = visitRanges(oldChars, newChars, chars, (x, y, length) => {
        const text = oldChars.slice(x, x + length).join('');
        append(left.parts, text, false); append(right.parts, text, false);
      }, (x, endX, y, endY) => {
        append(left.parts, oldChars.slice(x, endX).join(''), true);
        append(right.parts, newChars.slice(y, endY).join(''), true);
      });
      if (limited) coarse = true;
    }

    function changedRange(i, endI, j, endJ, limited) {
      if (limited) coarse = true;
      const leftCount = endI - i, rightCount = endJ - j;
      const count = Math.min(leftCount, rightCount), extra = Math.abs(leftCount - rightCount);
      // For unequal replacement blocks, choose the best monotone pairing.
      // State (s,e) means s pairs and e extra lines have already been consumed.
      const width = extra + 1, cost = count * width;
      let skip;
      if (count && extra && !limited && cost <= pairWork) {
        pairWork -= cost;
        skip = new Uint8Array(cost);
        const best = new Float64Array(width);
        for (let s = count - 1; s >= 0; s--) {
          for (let e = extra; e >= 0; e--) {
            const score = best[e] + similarity(a[i + s + (leftCount > rightCount ? e : 0)], b[j + s + (rightCount > leftCount ? e : 0)]);
            if (e < extra && best[e + 1] > score) { best[e] = best[e + 1]; skip[s * width + e] = 1; }
            else best[e] = score;
          }
        }
      } else if (count && extra && cost > pairWork) coarse = true;
      let e = 0;
      for (let s = 0; s < count; s++) {
        while (skip && skip[s * width + e]) { if (leftCount > rightCount) remove(i++); else add(j++); e++; }
        change(i++, j++);
      }
      while (i < endI) remove(i++);
      while (j < endJ) add(j++);
    }

    visitRanges(a, b, { left: lineBudget }, same, changedRange);
    return { rows, coarse };
  }

  globalThis.BADevTools ??= {};
  globalThis.BADevTools.compareText = compareText;
})();
