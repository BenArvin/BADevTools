'use strict';

const { md5 } = globalThis.BADevTools;

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const hex = byte => byte.toString(16).padStart(2, '0');

function readUtf8(bytes) {
  try { return decoder.decode(bytes); }
  catch { throw new Error('字节序列不是有效的 UTF-8 文本。'); }
}

function base64Encode(value) {
  const bytes = encoder.encode(value);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary);
}

function base64Decode(value) {
  const data = value.replace(/[\t\n\r ]/g, '');
  try {
    const binary = atob(data);
    if (btoa(binary).replace(/=+$/, '') !== data.replace(/=+$/, '')) throw new Error();
    return readUtf8(Uint8Array.from(binary, char => char.charCodeAt(0)));
  } catch (err) {
    if (err instanceof Error && err.message.includes('UTF-8')) throw err;
    throw new Error('请输入有效的标准 Base64 字符串，并检查末尾的填充符 =。');
  }
}

function escapeAscii(value) {
  // Escape a literal \\u prefix as well, so already escaped text survives a round trip.
  return value.replace(/\\(?=u)|[^\x00-\x7f]/g, unit => '\\u' + unit.charCodeAt(0).toString(16).padStart(4, '0'));
}

function unescapeAscii(value) {
  return value.replace(/\\u([\da-fA-F]{4})?/g, (_, digits) => {
    if (!digits) throw new Error('无效的 Unicode 转义：\\u 后需要四位十六进制数字。');
    return String.fromCharCode(parseInt(digits, 16));
  });
}

function encodeHtmlHex(value) {
  return value.replace(/&(?=#[xX])|[^\u0000-\u00ff]/gu, char => `&#x${char.codePointAt(0).toString(16).toUpperCase()};`);
}

function decodeHtmlHex(value) {
  return value.replace(/&#x(?:([0-9a-f]+);)?/gi, (_, digits) => {
    const point = parseInt(digits, 16);
    if (!digits || point > 0x10ffff) throw new Error('无效的十六进制字符引用，例如「中」应写作 &#x4E2D;。');
    // Legacy tools also emit two UTF-16 surrogate references for one supplementary character.
    return String.fromCodePoint(point);
  });
}

function asciiEncode(value) {
  if (/[^\x00-\x7f]/.test(value)) throw new Error('ASCII 仅支持 0–127 范围内的字符；中文或其他 Unicode 字符请使用 UTF-8。');
  return Array.from(value, char => char.charCodeAt(0)).join(' ');
}

function asciiDecode(value) {
  if (!value.trim()) return '';
  return value.trim().split(/\s+/).map(token => {
    if (!/^\d{1,3}$/.test(token) || Number(token) > 127) throw new Error('请输入以空格分隔的十进制 ASCII 码，每项为 0–127。');
    return String.fromCharCode(Number(token));
  }).join('');
}

function utf8Decode(value) {
  const trimmed = value.trim();
  if (!trimmed) return '';
  const groups = trimmed.split(/\s+/);
  if (groups.some(group => !/^(?:[0-9a-f]{2})+$/i.test(group))) {
    throw new Error('每个字节需要两位十六进制数字，例如 e4 bd a0；字节之间可以省略空格。');
  }
  return readUtf8(Uint8Array.from(groups.join('').match(/../g), pair => parseInt(pair, 16)));
}

function urlTransform(value, decode) {
  try { return decode ? decodeURIComponent(value) : encodeURIComponent(value); }
  catch { throw new Error(decode ? '无效的 URL 组件：请检查 % 后的两位十六进制数字及 UTF-8 字节序列。' : '文本含有不完整的 Unicode 字符。'); }
}

// SHA-1 (FIPS 180-4) for legacy checksums, also available in local-file contexts.
function sha1(bytes) {
  const data = new DataView(new ArrayBuffer(Math.ceil((bytes.length + 9) / 64) * 64));
  new Uint8Array(data.buffer).set(bytes);
  data.setUint8(bytes.length, 0x80);
  data.setBigUint64(data.byteLength - 8, BigInt(bytes.length) * 8n);
  const state = new Uint32Array([0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0]);
  const words = new Uint32Array(80);
  const rotate = (word, bits) => (word << bits) | (word >>> (32 - bits));
  for (let base = 0; base < data.byteLength; base += 64) {
    for (let t = 0; t < 16; t++) words[t] = data.getUint32(base + 4 * t);
    for (let t = 16; t < 80; t++) words[t] = rotate(words[t-3] ^ words[t-8] ^ words[t-14] ^ words[t-16], 1);
    let [a, b, c, d, e] = state;
    for (let t = 0; t < 80; t++) {
      let f, k;
      if (t < 20) { f = (b & c) | (~b & d); k = 0x5a827999; }
      else if (t < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; }
      else if (t < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; }
      else { f = b ^ c ^ d; k = 0xca62c1d6; }
      const next = (rotate(a, 5) + f + e + k + words[t]) >>> 0;
      e = d; d = c; c = rotate(b, 30); b = a; a = next;
    }
    state[0] += a; state[1] += b; state[2] += c; state[3] += d; state[4] += e;
  }
  return Array.from(state, word => word.toString(16).padStart(8, '0')).join('');
}

const digestHint = '按 UTF-8 计算摘要。长度以十六进制字符计，短格式是完整摘要的截取值。仅用于兼容性校验。';
globalThis.BADevTools.operations = {
  url: {
    title: 'URL', hint: '按 URL 组件转换，适合参数值而非整个网址。空格编码为 %20，解码时 + 保持原样。',
    sample: ['你好 / A+B', '%E4%BD%A0%E5%A5%BD%20%2F%20A%2BB'],
    encode: text => urlTransform(text, false), decode: text => urlTransform(text, true),
  },
  base64: {
    title: 'Base64', hint: '在 UTF-8 文本和标准 Base64 之间转换，支持中文、换行和 emoji。不用于加密，也不用于还原二进制文件。',
    sample: ['Hello, 世界!', 'SGVsbG8sIOS4lueVjCE='], encode: base64Encode, decode: base64Decode,
  },
  ascii: {
    title: 'ASCII', formatLabel: 'Unicode 转义（\\uXXXX）',
    hint: '中文没有 ASCII 码。此格式用 ASCII 字符写出 Unicode 转义，例如：中文 ↔ \\u4e2d\\u6587。',
    sample: ['中文 A', '\\u4e2d\\u6587 A'], encode: escapeAscii, decode: unescapeAscii,
    alternatives: { decimal: {
      formatLabel: 'ASCII 十进制（0–127）', hint: '标准 ASCII 模式只支持 0–127，多个十进制字符码用空格分隔。',
      sample: ['Hello!', '72 101 108 108 111 33'], encode: asciiEncode, decode: asciiDecode,
    } },
  },
  utf8: {
    title: 'UTF-8', formatLabel: 'HTML 十六进制字符引用（参考页）',
    hint: '参考页使用 HTML 字符引用，例如：中文 ↔ &#x4E2D;&#x6587;。如需真正的 UTF-8 字节，请切换表示格式。',
    sample: ['中文 A', '&#x4E2D;&#x6587; A'], encode: encodeHtmlHex, decode: decodeHtmlHex,
    alternatives: { bytes: {
      formatLabel: 'UTF-8 十六进制字节', hint: '中文 ↔ e4 b8 ad e6 96 87。解码接受连续或用空白分隔的十六进制字节。',
      sample: ['中文', 'e4 b8 ad e6 96 87'], encode: text => Array.from(encoder.encode(text), hex).join(' '), decode: utf8Decode,
    } },
  },
  sha1: {
    title: 'SHA-1', hint: digestHint, sample: ['abc'],
    encode: text => sha1(encoder.encode(text)),
    lengths: [['完整 · 40 位', 0, 40], ['前 16 位', 0, 16], ['前 8 位', 0, 8]],
  },
  md5: {
    title: 'MD5', hint: digestHint, sample: ['abc'], encode: text => md5(encoder.encode(text)),
    lengths: [['完整 · 32 位', 0, 32], ['中间 16 位（第 9–24 位）', 8, 24]],
  },
};
