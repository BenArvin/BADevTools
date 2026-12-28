(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const original = el('original'), modified = el('modified'), viewport = el('viewport');
  let rows = [], starts = [], ends = [], current = -1;

  function appendSide(row, side, kind, oldSide) {
    const gutter = document.createElement('td'), text = document.createElement('td');
    gutter.className = 'gutter';
    row.append(gutter, text);
    if (!side) {
      text.className = 'gap';
      text.setAttribute('aria-label', '无对应行');
      return;
    }
    const changed = kind !== 'equal';
    const tone = changed ? (oldSide ? 'minus' : 'plus') : '';
    gutter.dataset.number = String(side.number);
    gutter.setAttribute('aria-label', `第 ${side.number} 行${changed ? (oldSide ? '，删除' : '，新增') : ''}`);
    text.className = 'text';
    if (tone) { gutter.classList.add(tone); text.classList.add(tone); }
    for (const part of side.parts) {
      if (part.changed && kind === 'change') {
        const mark = document.createElement('mark');
        mark.textContent = part.text;
        text.append(mark);
      } else text.append(part.text);
    }
    if (changed && !text.textContent) {
      const empty = document.createElement('span');
      empty.className = 'empty-line'; empty.textContent = '空行'; text.append(empty);
    }
  }

  function renderRows() {
    const fragment = document.createDocumentFragment();
    for (const row of rows) {
      const tr = document.createElement('tr');
      appendSide(tr, row.left, row.kind, true);
      appendSide(tr, row.right, row.kind, false);
      fragment.append(tr);
    }
    el('rows').replaceChildren(fragment);
    viewport.scrollTop = 0;
    scheduleView();
  }

  function goToChange(index, i = starts[index]) {
    current = index;
    el('rows').querySelector('.current')?.classList.remove('current');
    const target = el('rows').children[i];
    target.classList.add('current');
    viewport.scrollTop += target.getBoundingClientRect().top - viewport.querySelector('th').getBoundingClientRect().bottom;
    el('position').textContent = `${index + 1} / ${starts.length}`;
  }

  const map = el('minimap'), track = el('map-track'), canvas = el('map-colors');
  const view = el('map-view'), tip = el('map-preview');
  let previewIndex = -1, previewRow = -1, frame = 0;

  function paintMap() {
    if (map.hidden || !rows.length) return;
    const w = track.clientWidth, h = track.clientHeight;
    if (!w || !h) return;
    const scale = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext('2d');
    ctx.scale(canvas.width / w, canvas.height / h);
    const lane = Math.floor((w - 6) / 2);
    // Sample context once per screen pixel; paint all changes afterwards so isolated edits stay visible.
    ctx.fillStyle = '#cbd1d8';
    const samples = Math.min(rows.length, Math.ceil(h / 3));
    for (let s = 0; s < samples; s++) {
      const i = Math.floor(s * rows.length / samples), y = (i + .5) * h / rows.length;
      [rows[i].left, rows[i].right].forEach((side, k) => {
        if (side) ctx.fillRect(2 + k * (lane + 2), y, Math.min(lane, 2 + (side.parts[0]?.text.length || 0) / 3), 1);
      });
    }
    starts.forEach((start, n) => {
      for (let i = start; i <= ends[n];) {
        const kind = rows[i].kind;
        let end = i + 1;
        while (end <= ends[n] && rows[end].kind === kind) end++;
        const height = Math.min(h, Math.max(3, (end - i) * h / rows.length));
        const y = Math.min(h - height, Math.max(0, (i + end) / 2 * h / rows.length - height / 2));
        if (kind !== 'add') { ctx.fillStyle = '#d67470'; ctx.fillRect(2, y, lane, height); }
        if (kind !== 'remove') { ctx.fillStyle = '#60a779'; ctx.fillRect(lane + 4, y, lane, height); }
        i = end;
      }
    });
    scheduleView();
  }

  function scheduleView() {
    if (map.hidden || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (map.hidden || !rows.length) return;
      const entries = el('rows').children, h = track.clientHeight;
      function rowAt(y) {
        let lo = 0, hi = entries.length;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          if (entries[mid].getBoundingClientRect().bottom <= y) lo = mid + 1; else hi = mid;
        }
        const rect = entries[lo]?.getBoundingClientRect();
        return lo + (rect ? Math.max(0, (y - rect.top) / rect.height) : 0);
      }
      const first = rowAt(viewport.querySelector('th').getBoundingClientRect().bottom);
      const last = rowAt(viewport.getBoundingClientRect().bottom);
      const height = Math.min(h, Math.max(3, (last - first) * h / rows.length));
      view.style.top = `${Math.min(h - height, first * h / rows.length)}px`;
      view.style.height = `${height}px`;
    });
  }

  function snippet(side) {
    const parts = side.parts, pos = Math.max(0, parts.findIndex(part => part.changed));
    let out = pos ? '…' + parts[pos - 1].text.slice(-14) : '';
    for (let i = pos; i < parts.length; i++) {
      const room = 72 - out.length;
      if (parts[i].text.length > room) return out + parts[i].text.slice(0, room) + '…';
      out += parts[i].text;
    }
    return out || '空行';
  }

  function preview(index, row = starts[index]) {
    if (index < 0 || index >= starts.length) return;
    previewIndex = index; previewRow = row;
    const { left, right } = rows[row];
    const lines = [`第 ${index + 1} / ${starts.length} 处差异`];
    if (left) lines.push(`原文 ${left.number}：${snippet(left)}`);
    if (right) lines.push(`修改稿 ${right.number}：${snippet(right)}`);
    tip.textContent = lines.join('\n'); tip.hidden = false;
    track.setAttribute('aria-describedby', tip.id);
    const y = (row + .5) / rows.length * track.clientHeight;
    tip.style.top = `${Math.max(0, Math.min(map.clientHeight - tip.offsetHeight, y - tip.offsetHeight / 2))}px`;
  }

  function hidePreview() {
    tip.hidden = true; previewIndex = previewRow = -1;
    track.removeAttribute('aria-describedby');
  }

  function pointToChange(event) {
    if (!starts.length) return;
    const rect = track.getBoundingClientRect();
    const row = Math.max(0, Math.min(rows.length - 1, Math.floor((event.clientY - rect.top) / rect.height * rows.length)));
    let lo = 0, hi = ends.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (ends[mid] < row) lo = mid + 1; else hi = mid;
    }
    let n = Math.min(lo, starts.length - 1);
    if (n > 0 && row < starts[n] && row - ends[n - 1] < starts[n] - row) n--;
    preview(n, Math.max(starts[n], Math.min(ends[n], row)));
  }

  track.addEventListener('pointermove', pointToChange);
  track.addEventListener('pointerleave', hidePreview);
  track.addEventListener('blur', hidePreview);
  track.addEventListener('focus', () => preview(Math.max(0, current)));
  track.addEventListener('keydown', event => {
    if (event.key === 'Escape') { hidePreview(); return; }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const n = previewIndex < 0 ? current : previewIndex;
    preview(event.key === 'Home' ? 0 : event.key === 'End' ? starts.length - 1 : Math.max(0, Math.min(starts.length - 1, n + (event.key === 'ArrowDown' ? 1 : -1))));
  });
  track.addEventListener('click', event => {
    if (event.detail) pointToChange(event);
    if (previewIndex >= 0) goToChange(previewIndex, previewRow);
  });
  viewport.addEventListener('scroll', scheduleView, { passive: true });
  new ResizeObserver(() => { hidePreview(); paintMap(); }).observe(track);

  function compare() {
    if (!original.value && !modified.value) {
      el('status').textContent = '请至少在一侧输入文本。'; original.focus(); return;
    }
    const result = globalThis.BADevTools.compareText(original.value, modified.value);
    rows = result.rows; starts = []; ends = []; current = -1;
    const counts = { add: 0, remove: 0, change: 0 };
    rows.forEach((row, i) => {
      if (row.kind === 'equal') return;
      counts[row.kind]++;
      if (i === 0 || rows[i - 1].kind === 'equal') starts.push(i);
      if (i === rows.length - 1 || rows[i + 1].kind === 'equal') ends.push(i);
    });
    el('inputs').hidden = el('compare').hidden = el('example').hidden = true;
    el('result').hidden = el('edit').hidden = false;
    map.hidden = el('legend').hidden = el('change-nav').hidden = !starts.length;
    el('prev').disabled = el('next').disabled = starts.length < 2;
    const summary = starts.length ? `${starts.length} 处差异 · 修改 ${counts.change} 行，新增 ${counts.add} 行，删除 ${counts.remove} 行。` : '两段文本相同，没有差异。';
    el('status').textContent = summary + (result.coarse ? ' 部分较大的改动已按区块标注。' : '');
    viewport.style.setProperty('--gutter-width', `${String(rows.length).length}ch`);
    renderRows();
    if (starts.length) { goToChange(0); paintMap(); }
    viewport.focus({ preventScroll: true });
  }

  el('compare').addEventListener('click', compare);
  el('edit').addEventListener('click', () => {
    el('inputs').hidden = el('compare').hidden = el('example').hidden = false;
    el('result').hidden = el('edit').hidden = map.hidden = el('legend').hidden = el('change-nav').hidden = true;
    hidePreview();
    el('rows').replaceChildren(); rows = []; starts = []; ends = [];
    el('status').textContent = '修改文本后，点击「开始对比」更新结果。';
    original.focus();
  });
  el('inputs').addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.isComposing) { event.preventDefault(); compare(); }
  });
  el('example').addEventListener('click', () => {
    original.value = '服务配置\n环境：测试\n日志级别：INFO\n缓存时间：30 秒\n旧版兼容：开启\n连接设置\n超时：5 秒';
    modified.value = '服务配置\n环境：生产\n日志级别：INFO\n缓存时间：60 秒\n连接设置\n重试：3 次\n超时：5 秒';
    el('status').textContent = '示例已填入，点击「开始对比」查看改动。';
  });
  el('prev').addEventListener('click', () => goToChange((current - 1 + starts.length) % starts.length));
  el('next').addEventListener('click', () => goToChange((current + 1) % starts.length));
})();
