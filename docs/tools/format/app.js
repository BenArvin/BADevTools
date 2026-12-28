'use strict';

(() => {
  const examples = {
    json: '{\n  "name": "工具箱",\n  "formats": ["json", "yaml"],\n  "offline": true\n}',
    yaml: 'name: 工具箱\nformats: [json,yaml]\nsettings: {offline: true}',
    js: 'function greeting(name) {\n  const text = `你好，${name}`;\n  return text;\n}',
    html: '<main>\n  <h1>工具箱</h1>\n  <section>\n    <p>本地格式化</p>\n  </section>\n</main>',
  };
  const el = id => document.getElementById(id);
  const source = el('source'), result = el('result'), paint = el('paint');
  const links = [...document.querySelectorAll('.formats a')];
  const drafts = new Map();
  let kind, issue, version = 0;

  function message(text = '', error = false) {
    el('message').textContent = text;
    el('message').dataset.error = String(error);
  }
  function syncScroll() {
    paint.style.transform = `translate(${-source.scrollLeft}px, ${-source.scrollTop}px)`;
  }
  function clearIssue() {
    issue = null;
    paint.replaceChildren();
    el('editor-box').classList.remove('invalid');
    source.removeAttribute('aria-invalid');
    el('locate').hidden = true;
  }
  function locate() {
    if (!issue) return;
    const { start, end } = issue;
    source.focus({ preventScroll: true });
    source.setSelectionRange(start, end);
    const mark = paint.querySelector('mark');
    source.scrollTop = Math.max(0, mark.offsetTop - source.clientHeight / 2);
    source.scrollLeft = Math.max(0, mark.offsetLeft - source.clientWidth / 2);
    syncScroll();
    source.scrollIntoView({ block: 'nearest' });
  }
  function showIssue(error) {
    issue = error;
    const text = source.value;
    const { start, end, line, column } = error;
    const mark = document.createElement('mark');
    // Keep the underline on the first offending line. Zero-width EOF/newline errors get a caret.
    const length = text.slice(start, end).split('\n')[0].length;
    mark.textContent = text.slice(start, start + length);
    if (!length) mark.className = 'point';
    paint.replaceChildren(document.createTextNode(text.slice(0, start)), mark, document.createTextNode(text.slice(start + length)));
    source.setAttribute('aria-invalid', 'true');
    el('editor-box').classList.add('invalid');
    el('locate').hidden = false;
    message(`第 ${line} 行，第 ${column} 列：${error.message}`, true);
    locate();
  }
  function invalidate() {
    version++;
    clearIssue();
    result.value = '';
    el('copy').disabled = true;
    el('result-label').textContent = '处理结果';
    message();
  }
  function selectFormat() {
    if (kind) drafts.set(kind, { source: source.value, result: result.value, label: el('result-label').textContent });
    invalidate();
    const id = location.hash.slice(1);
    kind = Object.hasOwn(examples, id) ? id : 'json';
    el('minify').hidden = kind === 'yaml';
    const target = { json: 'YAML', yaml: 'JSON' }[kind];
    el('convert').hidden = !target;
    el('convert').textContent = target ? `转为 ${target}` : '';
    const draft = drafts.get(kind);
    source.value = draft?.source ?? '';
    result.value = draft?.result ?? '';
    el('result-label').textContent = draft?.label ?? '处理结果';
    el('copy').disabled = !result.value;
    for (const link of links) {
      if (link.hash === `#${kind}`) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    }
    source.placeholder = `粘贴 ${links.find(link => link.hash === `#${kind}`).textContent} 原文…`;
  }
  async function run(mode = 'format') {
    invalidate();
    const ticket = version;
    const input = source.value;
    const action = { format: '格式化', minify: '压缩', convert: el('convert').textContent }[mode];
    try {
      const tools = globalThis.BADevTools;
      const output = mode === 'convert' ? await tools.convertSource(kind, input) : await tools.formatSource(kind, input, mode);
      if (ticket !== version) return;
      result.value = output;
      el('copy').disabled = !output;
      el('result-label').textContent = mode === 'convert' ? `${kind === 'json' ? 'YAML' : 'JSON'} 结果` : `${action}结果`;
      if (mode === 'minify') {
        const bytes = new TextEncoder();
        const sizes = `${bytes.encode(input).length} → ${bytes.encode(output).length} 字节`;
        message(output === input ? `原文已是紧凑形式（${sizes}）。` : `压缩完成（${sizes}）${output ? '，结果见右栏。' : '，结果为空。'}`);
      } else {
        message(`${action}完成，原文未改动。`);
      }
    } catch (error) {
      if (ticket !== version) return;
      if (typeof error.start === 'number') showIssue(error);
      else message(`未能${action}：${error.message}`, true);
    }
  }
  source.addEventListener('input', invalidate);
  source.addEventListener('scroll', syncScroll);
  source.addEventListener('keydown', event => {
    if (!event.isComposing && (event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); run(); }
  });
  el('format').addEventListener('click', () => run());
  el('minify').addEventListener('click', () => run('minify'));
  el('convert').addEventListener('click', () => run('convert'));
  el('locate').addEventListener('click', locate);
  for (const id of ['clear', 'example']) el(id).addEventListener('click', () => {
    invalidate();
    source.value = id === 'example' ? examples[kind] : '';
    source.focus();
  });
  el('copy').addEventListener('click', async () => {
    const ticket = version;
    try {
      await navigator.clipboard.writeText(result.value);
      if (version === ticket) message('已复制结果。');
    } catch {
      if (version !== ticket) return;
      result.focus(); result.select(); message('已选中结果，请手动复制。');
    }
  });
  window.addEventListener('hashchange', selectFormat);
  selectFormat();
})();
