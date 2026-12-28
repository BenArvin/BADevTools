'use strict';

const { operations } = globalThis.BADevTools;
const byId = id => document.getElementById(id);
const plain = byId('plain');
const coded = byId('coded');
const statusLine = byId('status');
const format = byId('format');
const links = [...document.querySelectorAll('.formats a')];
const drafts = new Map();
const lastFormats = new Map();
let key, variant;

function activeCodec() {
  return operations[key].alternatives?.[variant] ?? operations[key];
}

function message(text = '', isError = false) {
  statusLine.textContent = text;
  statusLine.dataset.error = String(isError);
}

function resetFeedback() {
  plain.removeAttribute('aria-invalid');
  coded.removeAttribute('aria-invalid');
  message();
}

function saveDraft() {
  if (key) drafts.set(`${key}/${variant}`, { plain: plain.value, coded: coded.value });
}

function renderDigests() {
  const list = byId('digests');
  list.replaceChildren();
  if (!operations[key].lengths) return;
  if (!coded.value) {
    const empty = document.createElement('p');
    empty.className = 'empty-note';
    empty.textContent = '计算后在此显示完整摘要及短格式。';
    list.append(empty);
    return;
  }
  for (const [label, start, end] of operations[key].lengths) {
    const group = document.createElement('div');
    group.className = 'digest-group';
    const heading = document.createElement('h4');
    heading.textContent = label;
    group.append(heading);
    const lower = coded.value.slice(start, end);
    for (const [name, value] of [['小写', lower], ['大写', lower.toUpperCase()]]) {
      const row = document.createElement('div');
      row.className = 'digest-row';
      const caption = document.createElement('span');
      caption.textContent = name;
      const field = document.createElement('code');
      field.textContent = value;
      field.id = `digest-${end}-${name}`;
      const fieldLabel = `${operations[key].title} ${label} ${name}`;
      field.setAttribute('aria-label', fieldLabel);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'action';
      button.textContent = '复制';
      button.dataset.copy = field.id;
      button.setAttribute('aria-label', `复制 ${fieldLabel}`);
      row.append(caption, field, button);
      group.append(row);
    }
    list.append(group);
  }
}

function restoreDraft() {
  const op = activeCodec();
  const draft = drafts.get(`${key}/${variant}`);
  plain.value = draft?.plain ?? '';
  coded.value = draft?.coded ?? '';
  resetFeedback();
  byId('hint').textContent = op.hint;
  plain.placeholder = `例如：${op.sample[0]}`;
  coded.placeholder = op.decode ? `例如：${op.sample[1]}` : '';
  renderDigests();
}

function selectFromUrl() {
  saveDraft();
  const id = location.hash.slice(1);
  key = Object.hasOwn(operations, id) ? id : 'url';
  variant = lastFormats.get(key) ?? 'default';
  const op = operations[key];
  const isHash = Boolean(op.lengths);
  byId('operation-title').textContent = op.title;
  byId('format-control').hidden = !op.alternatives;
  format.replaceChildren();
  if (op.alternatives) {
    format.add(new Option(op.formatLabel, 'default'));
    for (const [value, item] of Object.entries(op.alternatives)) format.add(new Option(item.formatLabel, value));
    format.value = variant;
  }
  byId('decode').hidden = !op.decode;
  byId('encode-label').textContent = op.encodeLabel ?? (isHash ? '计算摘要' : '编码');
  byId('decode-label').textContent = op.decodeLabel ?? '解码';
  plain.labels[0].textContent = op.plainLabel ?? '原文';
  coded.labels[0].textContent = op.codedLabel ?? '编码文本';
  for (const field of [plain, coded]) {
    document.querySelector(`[data-copy="${field.id}"]`).setAttribute('aria-label', `复制${field.labels[0].textContent}`);
  }
  coded.readOnly = !op.decode;
  byId('coded-field').hidden = isHash;
  byId('digest-field').hidden = !isHash;
  byId('fields').classList.toggle('hash-mode', isHash);
  links.forEach(link => {
    if (link.hash === `#${key}`) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  });
  restoreDraft();
}

function transform(direction) {
  const encoding = direction === 'encode';
  const source = encoding ? plain : coded;
  const target = encoding ? coded : plain;
  resetFeedback();
  try {
    target.value = activeCodec()[direction](source.value);
    renderDigests();
    message(operations[key].lengths ? '已计算摘要。' : '转换完成。');
  } catch (error) {
    source.setAttribute('aria-invalid', 'true');
    source.focus();
    let where = '';
    if (Number.isInteger(error.offset)) {
      const at = Math.max(0, Math.min(error.offset, source.value.length));
      const lines = source.value.slice(0, at).split('\n');
      source.setSelectionRange(at, Math.min(at + 1, source.value.length));
      where = `第 ${lines.length} 行，第 ${lines.at(-1).length + 1} 列：`;
    }
    message(where + (error.message || '无法处理此输入。'), true);
  }
}

window.addEventListener('hashchange', selectFromUrl);
format.addEventListener('change', () => {
  saveDraft();
  variant = format.value;
  lastFormats.set(key, variant);
  restoreDraft();
});
byId('encode').addEventListener('click', () => transform('encode'));
byId('decode').addEventListener('click', () => transform('decode'));
plain.addEventListener('input', () => {
  resetFeedback();
  if (!operations[key].decode && coded.value) {
    coded.value = '';
    renderDigests();
  }
});
coded.addEventListener('input', resetFeedback);
function replacePlain(text) {
  resetFeedback();
  plain.value = text;
  coded.value = '';
  renderDigests();
  plain.focus();
}
byId('example').addEventListener('click', () => replacePlain(activeCodec().sample[0]));
byId('clear').addEventListener('click', () => replacePlain(''));
document.addEventListener('click', async event => {
  const button = event.target.closest('button[data-copy]');
  if (!button) return;
  const field = byId(button.dataset.copy);
  const text = field.value ?? field.textContent;
  if (!text) return message('没有可复制的文本。');
  const fromKey = key, fromVariant = variant;
  const stillVisible = () => fromKey === key && fromVariant === variant && button.isConnected;
  try {
    await navigator.clipboard.writeText(text);
    if (stillVisible()) message('已复制。');
  } catch {
    if (!stillVisible()) return;
    if (field.select) {
      field.focus();
      field.select();
    } else {
      const range = document.createRange();
      range.selectNodeContents(field);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }
    message('已选中文本，请手动复制。');
  }
});
selectFromUrl();
