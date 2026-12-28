'use strict';

(() => {
  const maxDepth = 128, maxAliases = 100, maxJsonLength = 8 * 1024 * 1024;

  function diagnostic(text, message, start = 0, end = start + 1) {
    start = Math.max(0, Math.min(start, text.length));
    end = Math.max(start, Math.min(end, text.length));
    const prefix = text.slice(0, start);
    return Object.assign(new SyntaxError(message), {
      start, end, line: prefix.split('\n').length, column: start - prefix.lastIndexOf('\n'),
    });
  }

  // JSON number spelling and quoted strings are valid YAML 1.2 scalar syntax.
  // Let the YAML library format collections without coercing numbers or folding string values.
  class ScalarToken { constructor(text) { this.text = text; } }
  const scalarTag = {
    tag: 'tag:yaml.org,2002:str', default: true,
    identify: value => value instanceof ScalarToken, stringify: node => node.value.text,
  };
  function quoteString(value) {
    const quoted = JSON.stringify(value).replace(/[\x7f-\x9f\ufeff\ufffe\uffff]/g,
      ch => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'));
    return new ScalarToken(quoted);
  }

  function jsonToYaml(text) {
    const { parseTree, printParseErrorCode, stringify } = globalThis.formatParsers;
    const errors = [];
    const root = parseTree(text, errors, { disallowComments: true, allowTrailingComma: false });
    if (errors.length) {
      const { error, offset, length } = errors[0];
      throw diagnostic(text, `JSON 语法错误：${printParseErrorCode(error)}`, offset, offset + length);
    }
    function read(node, depth) {
      if (depth > maxDepth) throw diagnostic(text, '数据嵌套过深。', node.offset);
      if (node.type === 'array') return node.children.map(item => read(item, depth + 1));
      if (node.type === 'object') {
        const keys = new Set(), map = new Map();
        for (const { children: [key, value] } of node.children) {
          if (keys.has(key.value)) throw diagnostic(text, 'JSON 对象的键重复，无法无损转换。', key.offset, key.offset + key.length);
          keys.add(key.value);
          // Keep normal keys readable; quote unusual characters that plain YAML cannot carry safely.
          const name = /[\u007f-\u009f\ufeff\ufffe\uffff]/.test(key.value) ? quoteString(key.value) : key.value;
          map.set(name, read(value, depth + 1));
        }
        return map;
      }
      if (node.type === 'number') return new ScalarToken(text.slice(node.offset, node.offset + node.length));
      if (node.type === 'string') return quoteString(node.value);
      return node.value;
    }
    return stringify(read(root, 0), { customTags: [scalarTag], compat: 'yaml-1.1', doubleQuotedAsJSON: true, lineWidth: 0 });
  }

  // The YAML 1.2 core schema also permits +01.2, .5, 1. and hex/octal integers.
  // Convert their spelling to JSON syntax without routing the value through Number.
  function jsonNumber(node) {
    if (node.format === 'HEX' || node.format === 'OCT') return String(node.value);
    const match = /^([+-]?)(\d*)(?:\.(\d*))?([eE][+-]?\d+)?$/.exec(node.source);
    if (!match) return null; // .nan or ±.inf
    const [, sign, digits, fraction, exponent] = match;
    return (sign === '-' ? '-' : '') + (digits.replace(/^0+(?=\d)/, '') || '0') +
      (fraction ? '.' + fraction : '') + (exponent || '');
  }

  function yamlToJson(text) {
    const { parseAllDocuments, isAlias, isMap, isScalar, isSeq } = globalThis.formatParsers;
    const docs = parseAllDocuments(text, {
      prettyErrors: false, schema: 'core', resolveKnownTags: false, intAsBigInt: true,
      uniqueKeys: false, // Check resolved string keys with a Set below, including aliases.
    });
    const doc = docs[0];
    const issue = (doc ?? docs).errors[0] ?? (doc ?? docs).warnings[0];
    if (issue) throw diagnostic(text, `无法转换 YAML：${issue.message}`, ...issue.pos);
    if (!doc) throw diagnostic(text, '未找到 YAML 文档。', text.length);
    if (docs.length > 1) throw diagnostic(text, '一次只能转换一个 YAML 文档。', docs[1].range[0]);
    if (doc.directives.yaml.version !== '1.2') throw diagnostic(text, '仅支持 YAML 1.2 核心类型。', text.search(/^%YAML\b/m));

    const active = new Set(), aliasContext = {};
    let aliases = 0, result = '';
    function fail(node, message) {
      const [start, end] = node?.range ?? [0, 1];
      throw diagnostic(text, message, start, end);
    }
    function resolve(node) {
      if (!isAlias(node)) return node;
      if (++aliases > maxAliases) fail(node, 'YAML 别名展开次数过多。');
      const target = node.resolve(doc, aliasContext);
      if (!target) fail(node, 'YAML 别名没有对应的前置锚点。');
      if (active.has(target)) fail(node, '循环引用无法转换为 JSON。');
      return target;
    }
    function append(chunk, node) {
      if (result.length + chunk.length > maxJsonLength) fail(node, '展开后的 JSON 超过转换大小限制。');
      result += chunk;
    }
    function write(input, depth) {
      if (depth > maxDepth) fail(input, '数据嵌套过深。');
      const node = resolve(input);
      if (!node || isScalar(node)) {
        const value = node?.value ?? null;
        if (typeof value === 'number' || typeof value === 'bigint') {
          const number = jsonNumber(node);
          if (number === null) fail(node, 'JSON 不支持 NaN 或无穷大等非有限数值。');
          append(number, node);
        } else append(JSON.stringify(value), node);
        return;
      }
      const map = isMap(node);
      if (!map && !isSeq(node)) fail(node, '此 YAML 类型无法转换为 JSON。');
      const keys = map ? new Set() : null;
      active.add(node);
      append(map ? '{' : '[', node);
      for (const [i, item] of node.items.entries()) {
        append((i ? ',\n' : '\n') + '  '.repeat(depth + 1), node);
        if (map) {
          const key = resolve(item.key);
          if (!isScalar(key) || typeof key.value !== 'string') fail(item.key, 'JSON 对象的键必须是字符串。');
          if (key.value === '<<' && key.type === 'PLAIN' && !key.tag) fail(key, '不支持 YAML 合并键；如需字面键名，请给 << 加引号。');
          if (keys.has(key.value)) fail(item.key, 'YAML 映射的键重复，无法无损转换。');
          keys.add(key.value);
          append(JSON.stringify(key.value) + ': ', key);
        }
        write(map ? item.value : item, depth + 1);
      }
      if (node.items.length) append('\n' + '  '.repeat(depth), node);
      append(map ? '}' : ']', node);
      active.delete(node);
    }
    write(doc.contents, 0);
    append('\n', doc.contents);
    return result;
  }

  async function convertSource(kind, source) {
    const text = source.replace(/\r\n?/g, '\n');
    if (/^[ \t\n]*$/.test(text)) throw diagnostic(text, '请先输入要转换的内容。', text.length);
    try {
      if (kind === 'json') return jsonToYaml(text);
      if (kind === 'yaml') return yamlToJson(text);
      throw diagnostic(text, '仅支持 JSON 与 YAML/YML 互转。');
    } catch (error) {
      if (Number.isInteger(error.start)) throw error;
      throw diagnostic(text, error instanceof RangeError ? '数据过大或嵌套过深，无法转换。' : error.message);
    }
  }
  globalThis.BADevTools ??= {};
  globalThis.BADevTools.convertSource = convertSource;
})();
