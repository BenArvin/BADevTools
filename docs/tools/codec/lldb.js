'use strict';

(() => {
  const jsonNumber = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
  const escapes = new Map(Object.entries({ '"': '"', '\\': '\\', n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '/': '/' }));
  const maxSafe = String(Number.MAX_SAFE_INTEGER);

  function parseDump(text, quoteLarge = false) {
    let pos = 0;
    const output = [];
    function fail(message, offset = pos) { throw Object.assign(new SyntaxError(message), { offset }); }
    function spaces() { while (pos < text.length && /\s/.test(text[pos])) pos++; }
    function take(char) {
      spaces();
      if (text[pos] !== char) return false;
      pos++; return true;
    }
    function quoted() {
      pos++;
      let value = '';
      while (pos < text.length) {
        const c = text[pos++];
        if (c === '"') return value;
        if (c !== '\\') { value += c; continue; }
        const start = pos - 1, code = text[pos++];
        if (code === 'U' || code === 'u') {
          // Foundation descriptions use one four-digit escape per UTF-16 code unit.
          const unit = text.slice(pos, pos + 4);
          if (!/^[0-9a-fA-F]{4}$/.test(unit)) fail('Unicode 转义需要四位十六进制数字。', start);
          value += String.fromCharCode(parseInt(unit, 16)); pos += 4;
        } else if (escapes.has(code)) value += escapes.get(code);
        else fail('不支持的字符串转义。', start);
      }
      fail('字符串缺少结束双引号。', text.length);
    }
    function bare() {
      const start = pos;
      while (pos < text.length && !/[\s{}()=;,"\\]/.test(text[pos])) pos++;
      if (pos === start) fail('此处需要键名或值。');
      return text.slice(start, pos);
    }
    const line = depth => output.push('\n', '  '.repeat(depth));
    function collection(depth, dict) {
      const close = dict ? '}' : ')';
      pos++;
      output.push(dict ? '{' : '[');
      const keys = dict ? new Set() : null;
      let first = true;
      while (!take(close)) {
        if (!first) output.push(',');
        line(depth + 1);
        if (dict) {
          const at = pos, key = text[pos] === '"' ? quoted() : bare();
          if (keys.has(key)) fail(`重复的字典键 ${JSON.stringify(key)}。`, at);
          keys.add(key);
          if (!take('=')) fail('字典键后缺少等号 =。');
          output.push(JSON.stringify(key), ': ');
        }
        value(depth + 1);
        first = false;
        if (dict) {
          if (!take(';')) fail('字典成员后缺少分号 ;。');
        } else if (!take(',') && text[pos] !== close) fail('数组成员之间需要逗号，末尾需要右圆括号。');
      }
      if (!first) line(depth);
      output.push(dict ? '}' : ']');
    }
    function value(depth) {
      spaces();
      if (depth > 128) fail('嵌套超过 128 层。');
      if (text[pos] === '{' || text[pos] === '(') return collection(depth, text[pos] === '{');
      if (text[pos] === '"') { output.push(JSON.stringify(quoted())); return; }
      const token = bare();
      if (jsonNumber.test(token)) {
        const digits = token.replace(/^-/, '');
        const large = quoteLarge && /^\d+$/.test(digits) && (digits.length > maxSafe.length || (digits.length === maxSafe.length && digits > maxSafe));
        output.push(large ? JSON.stringify(token) : token);
      } else if (token === '<null>' || token === 'null') output.push('null');
      else if (token === 'true' || token === 'false') output.push(token);
      else output.push(JSON.stringify(token));
    }
    spaces();
    const prompt = /^\(lldb\)[ \t]+(?:po|p)\b[^\r\n]*\r?\n/.exec(text.slice(pos));
    if (prompt) { pos += prompt[0].length; spaces(); }
    const prefix = /^(?:\([^()\r\n]*\*[^()\r\n]*\)\s*)?\$\d+\s*=\s*(?:0x[\da-f]+\s+(?=[{(]))?/i.exec(text.slice(pos));
    if (prefix) pos += prefix[0].length;
    if (!['{', '('].includes(text[pos])) fail('请粘贴以 { 或 ( 开头的 LLDB 字典或数组描述。');
    value(0);
    take(';'); spaces();
    if (pos !== text.length) fail('集合结束后还有多余的内容。');
    return output.join('');
  }

  const sample = ['{ app_name = PostMgr; body = { postlist = ({ postid = 14534601343937900594; name = "Hi\\Ud83d\\Ude04"; }); }; }'];
  const hint = '粘贴 po 输出的字典或数组。引号内始终是字符串；未加引号的 JSON 数字按数字输出，其他普通单词按字符串输出。';
  globalThis.BADevTools.operations.lldb = {
    title: 'LLDB → JSON', plainLabel: 'LLDB 输出', codedLabel: 'JSON 结果', encodeLabel: '转 JSON',
    formatLabel: '保留原始数字', hint: hint + ' 大整数保留原始数字文本；交给 JS 读取时可选择字符串模式。', sample,
    encode: text => parseDump(text),
    alternatives: { safeIds: {
      formatLabel: '超大整数转字符串', hint: hint + ' 超出 JS 安全整数范围的整数作为字符串输出。', sample,
      encode: text => parseDump(text, true),
    } },
  };
})();
