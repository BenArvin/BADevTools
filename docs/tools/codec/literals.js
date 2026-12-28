(() => {
  'use strict';

  const escapes = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', '\\': '\\', '"': '"', "'": "'" };
  const controlNames = { '\n': 'n', '\r': 'r', '\t': 't', '\b': 'b', '\f': 'f', '\v': 'v' };
  const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const isHex = c => /^[0-9a-f]$/i.test(c);
  const isSurrogate = n => n >= 0xd800 && n <= 0xdfff;

  function fail(message, offset) {
    const error = new SyntaxError(message);
    error.offset = offset;
    throw error;
  }

  function encode(raw, quote, oc) {
    let text = oc ? '@' + quote : quote;
    let offset = 0;
    for (const char of raw) {
      const n = char.codePointAt(0);
      if (char === quote || char === '\\') text += '\\' + char;
      else if (Object.hasOwn(controlNames, char)) text += '\\' + controlNames[char];
      else if (isSurrogate(n) && oc) fail('OC 字面量不能表示未配对的 UTF-16 代理项。', offset);
      else if (oc && (n < 32 || n === 127)) text += '\\' + n.toString(8).padStart(3, '0');
      else if (n < 32 || n === 127 || n === 0x2028 || n === 0x2029 || isSurrogate(n)) {
        text += '\\u' + n.toString(16).padStart(4, '0');
      } else text += char;
      offset += char.length;
    }
    return text + quote;
  }

  // Read only one static initializer; never hand the input to a language runtime.
  function decode(source, oc) {
    let i = 0, text = '';
    const skipSpace = () => { while (/\s/.test(source.charAt(i))) i++; };
    const digits = (count, offset) => {
      let value = 0;
      for (let k = 0; k < count; k++) {
        if (!isHex(source.charAt(i))) fail(`此转义需要 ${count} 位十六进制数字。`, offset);
        value = value * 16 + parseInt(source[i++], 16);
      }
      return value;
    };

    // In an NSString literal, octal/hex escapes denote UTF-8 bytes, not code points.
    // Keep the run across adjacent quotes and line continuations before decoding it.
    const bytes = [];
    let bytesStart;
    const byte = (n, start) => {
      if (n > 255) fail('OC 字节转义超出 0–255。', start);
      if (!bytes.length) bytesStart = start;
      bytes.push(n);
    };
    const flushBytes = () => {
      if (!bytes.length) return;
      try { text += utf8.decode(Uint8Array.from(bytes)); }
      catch { fail('OC 字节转义不是有效的 UTF-8 文本。', bytesStart); }
      bytes.length = 0;
    };

    function readEscape(quote, start) {
      if (i === source.length) fail('反斜杠后缺少转义字符。', start);
      const e = source[i++];
      if (e === '\r' && source[i] === '\n') i++;
      if (e === '\r' || e === '\n' || (!oc && (e === '\u2028' || e === '\u2029'))) return;
      if (oc && e === 'x') {
        if (!isHex(source.charAt(i))) fail('\\x 后需要十六进制数字。', start);
        let n = 0;
        while (isHex(source.charAt(i))) {
          n = n * 16 + parseInt(source[i++], 16);
          if (n > 255) fail('OC 字节转义超出 0–255。', start);
        }
        byte(n, start);
        return;
      }
      if (oc && /^[0-7]$/.test(e)) {
        let octal = e;
        while (octal.length < 3 && /^[0-7]$/.test(source.charAt(i))) octal += source[i++];
        byte(parseInt(octal, 8), start);
        return;
      }
      flushBytes();
      if (Object.hasOwn(escapes, e)) text += escapes[e];
      else if (oc && e === 'a') text += '\x07';
      else if (oc && e === '?') text += '?';
      else if (!oc && (e === '/' || (quote === '`' && (e === '$' || e === '`')))) text += e;
      else if (!oc && e === '0' && !/\d/.test(source.charAt(i))) text += '\0';
      else if (!oc && e === 'x') text += String.fromCharCode(digits(2, start));
      else if (e === 'u' || (oc && e === 'U')) {
        let n;
        if (!oc && source[i] === '{') {
          i++;
          if (!isHex(source.charAt(i))) fail('\\u{…} 内需要十六进制数字。', start);
          n = 0;
          while (isHex(source.charAt(i))) {
            n = n * 16 + parseInt(source[i++], 16);
            if (n > 0x10ffff) fail('Unicode 码点超出范围。', start);
          }
          if (source[i++] !== '}') fail('Unicode 转义缺少右花括号。', start);
        } else n = digits(e === 'U' ? 8 : 4, start);
        if (n > 0x10ffff || (oc && isSurrogate(n))) fail('无效的 Unicode 码点。', start);
        text += String.fromCodePoint(n);
      } else fail(`不支持此转义：\\${e}。`, start);
    }

    function readString() {
      const quote = source[i];
      if (quote !== '"' && (oc || (quote !== "'" && quote !== '`'))) fail('此处需要字符串字面量。', i);
      i++;
      while (i < source.length) {
        const start = i, c = source[i++];
        if (c === quote) return;
        if (c === '\\') { readEscape(quote, start); continue; }
        if (quote === '`' && c === '$' && source[i] === '{') fail('不支持含插值表达式的模板字符串。', start);
        if (quote !== '`' && (c === '\r' || c === '\n')) fail('引号内的换行请写成 \\n。', start);
        flushBytes();
        if (quote === '`' && c === '\r') {
          if (source[i] === '\n') i++;
          text += '\n';
        } else if (oc && isSurrogate(c.charCodeAt(0))) {
          const n = source.codePointAt(start);
          if (isSurrogate(n)) fail('OC 字面量含未配对的 UTF-16 代理项。', start);
          text += c + source[i++];
        } else text += c;
      }
      fail('字符串缺少结束引号。', i);
    }

    skipSpace();
    const assignment = oc ? /^(?:NSString\s*\*\s*(?:const\s+)?)?[A-Za-z_]\w*\s*=\s*/
      : /^(?:(?:let|const|var)\s+)?[A-Za-z_$][\w$]*\s*=\s*/;
    const prefix = assignment.exec(source.slice(i));
    if (prefix) i += prefix[0].length;
    if (oc && source[i++] !== '@') fail('OC 字符串应以 @" 开头。', i - 1);
    readString();
    skipSpace();
    while (oc && (source[i] === '@' || source[i] === '"')) {
      if (source[i] === '@') i++;
      readString();
      skipSpace();
    }
    flushBytes();
    if (source[i] === ';') { i++; skipSpace(); }
    if (i !== source.length) fail('字面量后有多余内容；不支持表达式或多个语句。', i);
    return text;
  }

  const labels = { plainLabel: '字符串值', encodeLabel: '转字面量', decodeLabel: '还原文本' };
  const jsHint = '支持单、双引号和无插值的反引号字符串；可粘贴简单变量赋值。不执行代码，不接受拼接或插值表达式。';
  const jsSample = '你好，"世界"！\nIt\'s JS';
  const js = { ...labels, title: 'JS 字符串', codedLabel: 'JS 字面量', formatLabel: '双引号', hint: jsHint,
    sample: [jsSample, '"你好，\\"世界\\"！\\nIt\'s JS"'], encode: text => encode(text, '"', false), decode: text => decode(text, false) };
  globalThis.BADevTools.operations['js-string'] = { ...js, alternatives: {
    single: { ...js, formatLabel: '单引号', sample: [jsSample, "'你好，\"世界\"！\\nIt\\'s JS'"], encode: text => encode(text, "'", false) },
  } };
  globalThis.BADevTools.operations['oc-string'] = { ...labels, title: 'OC 字符串', codedLabel: 'OC 字面量',
    hint: '生成 @"…" 字面量；还原时支持相邻字符串、常见转义和简单 NSString * 赋值，不执行代码。',
    sample: ['你好，"世界"！\n路径：C:\\tmp', '@"你好，\\"世界\\"！\\n路径：C:\\\\tmp"'],
    encode: text => encode(text, '"', true), decode: text => decode(text, true) };
})();
