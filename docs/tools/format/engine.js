'use strict';

(() => {
  const jsonReasons = {
    InvalidSymbol: '无法识别的 JSON 符号', InvalidNumberFormat: '数字格式不正确',
    PropertyNameExpected: '此处需要双引号包围的属性名，不允许尾随逗号', ValueExpected: '此处缺少 JSON 值',
    ColonExpected: '属性名后缺少冒号', CommaExpected: '相邻成员之间缺少逗号',
    CloseBraceExpected: '缺少右花括号 }', CloseBracketExpected: '缺少右方括号 ]',
    EndOfFileExpected: 'JSON 值之后存在多余内容', InvalidCommentToken: '标准 JSON 不支持注释',
    UnexpectedEndOfComment: '标准 JSON 不支持注释', UnexpectedEndOfString: '字符串没有结束引号',
    UnexpectedEndOfNumber: '数字不完整', InvalidUnicode: 'Unicode 转义无效',
    InvalidEscapeCharacter: '字符串中的转义字符无效', InvalidCharacter: '字符串中含有非法字符',
  };
  const yamlReasons = { DUPLICATE_KEY: '映射键重复', BAD_INDENT: '缩进或集合边界不正确', MISSING_CHAR: '缺少必要字符', TAB_AS_INDENT: '缩进请使用空格而不是 Tab' };

  function diagnostic(text, message, start, end = start + 1) {
    start = Math.max(0, Math.min(start, text.length));
    end = Math.max(start, Math.min(end, text.length));
    const before = text.slice(0, start).split('\n');
    return Object.assign(new SyntaxError(message), { start, end, line: before.length, column: before.at(-1).length + 1 });
  }

  function offset(text, loc) {
    if (typeof loc.offset === 'number') return loc.offset;
    const lines = text.split('\n');
    const line = Math.min(lines.length, Math.max(1, loc.line));
    let start = 0;
    for (let i = 0; i < line - 1; i++) start += lines[i].length + 1;
    return start + Math.max(0, Math.min(lines[line - 1].length, loc.column - 1));
  }

  function formatJson(text, compact) {
    const { visit, printParseErrorCode, createScanner, format, applyEdits } = globalThis.formatParsers;
    visit(text, { onError(code, index, length) {
      const name = printParseErrorCode(code);
      throw diagnostic(text, jsonReasons[name] ?? name, index, index + length);
    } }, { disallowComments: true, allowTrailingComma: false });
    // Only edit whitespace: do not deserialize numbers, string escapes or duplicate keys.
    if (compact) {
      const scanner = createScanner(text, true);
      const tokens = [];
      for (;;) {
        scanner.scan();
        if (!scanner.getTokenLength()) break;
        tokens.push(text.slice(scanner.getTokenOffset(), scanner.getPosition()));
      }
      return tokens.join('');
    }
    return applyEdits(text, format(text, undefined, { tabSize: 2, insertSpaces: true, eol: '\n' })).trim() + '\n';
  }

  function checkHtml(text, root) {
    const optional = new Set(['html','head','body','p','li','dt','dd','rt','rp','rb','rtc','optgroup','option','colgroup','thead','tbody','tfoot','tr','td','th']);
    const nodes = [root];
    while (nodes.length) {
      const node = nodes.pop();
      if (node.type === 'element' && !node.endSourceSpan && !node.tagDefinition?.isVoid && !(optional.has(node.name) && !node.namespace)) {
        throw diagnostic(text, `标签 <${node.name}> 缺少结束标签`, node.startSourceSpan.start.offset, node.startSourceSpan.end.offset);
      }
      if (node.children) for (let i = node.children.length - 1; i >= 0; i--) nodes.push(node.children[i]);
    }
  }

  function compactHtml(text, root) {
    const protectedTags = new Set(['pre', 'textarea', 'script', 'style', 'template', 'title', 'xmp', 'iframe', 'noscript', 'plaintext', 'listing']);
    const blocks = new Set('html head body main div section article aside header footer nav h1 h2 h3 h4 h5 h6 p ul ol li dl dt dd form fieldset table caption thead tbody tfoot tr th td figure figcaption blockquote hr pre'.split(' '));
    const isBlock = n => n?.type === 'docType' || (n?.type === 'element' && blocks.has(n.name));
    const edits = [];
    function edit(start, end, replacement) {
      if (text.slice(start, end) !== replacement) edits.push({ start, end, replacement });
    }
    function visit(parent) {
      const children = parent.children ?? [];
      const removable = n => n.type === 'comment' && /^<!--(?!\s*(?:\[|!|#|@|\$|\/\$|ko\b|\/ko\b))/i.test(text.slice(n.sourceSpan.start.offset, n.sourceSpan.end.offset));
      for (let i = 0; i < children.length; i++) {
        const node = children[i];
        if (node.type === 'element') {
          // Preserve attribute names, quotes and values; only tighten their separators.
          let last = node.nameSpan.end.offset;
          for (const attr of node.attrs) {
            const at = attr.sourceSpan.start.offset;
            if (/^[\t\n\f ]+$/.test(text.slice(last, at))) edit(last, at, ' ');
            if (attr.keySpan && attr.valueSpan) {
              const from = attr.keySpan.end.offset, to = attr.valueSpan.start.offset;
              if (/^[\t\n\f ]*=[\t\n\f ]*$/.test(text.slice(from, to))) edit(from, to, '=');
            }
            last = attr.sourceSpan.end.offset;
          }
          const tagEnd = node.startSourceSpan.end.offset;
          if (/^[\t\n\f ]+>$/.test(text.slice(last, tagEnd))) edit(last, tagEnd, '>');
          if (!protectedTags.has(node.name) && !node.namespace && !node.attrs.some(a => a.name === 'style' && /white-space/i.test(a.value))) visit(node);
        } else if (node.type === 'text' || removable(node)) {
          const before = children[i - 1], parts = [];
          let end = node.sourceSpan.start.offset;
          do {
            const next = children[i];
            end = next.sourceSpan.end.offset;
            if (next.type === 'text') parts.push(text.slice(next.sourceSpan.start.offset, end));
            i++;
          } while (i < children.length && (children[i].type === 'text' || removable(children[i])));
          const after = children[i--];
          const blockParent = parent === root || isBlock(parent);
          let value = parts.join('').replace(/[\t\n\f ]+/g, ' ');
          if (isBlock(before) || (!before && blockParent)) value = value.replace(/^ /, '');
          if (isBlock(after) || (!after && blockParent)) value = value.replace(/ $/, '');
          edit(node.sourceSpan.start.offset, end, value);
        }
      }
    }
    visit(root);
    let last = 0;
    const parts = [];
    for (const { start, end, replacement } of edits) {
      parts.push(text.slice(last, start), replacement);
      last = end;
    }
    parts.push(text.slice(last));
    return parts.join('');
  }

  async function formatSource(kind, source, mode = 'format') {
    const compact = mode === 'minify';
    if (compact && !['json', 'js', 'html'].includes(kind)) throw new Error('此格式不支持压缩。');
    const text = source.replace(/\r\n?/g, '\n');
    if (!text.trim()) throw diagnostic(text, '请先输入要处理的内容。', text.length);
    if (kind === 'json') return formatJson(text, compact);
    const parser = { yaml: 'yaml', js: 'babel', html: 'html' }[kind];
    if (!parser) throw new Error('不支持的格式。');
    const plugins = globalThis.prettierPlugins;
    if (kind === 'yaml') {
      const documents = globalThis.formatParsers.parseAllDocuments(text, { prettyErrors: false });
      for (const doc of documents) {
        const error = doc.errors[0];
        if (error) throw diagnostic(text, yamlReasons[error.code] ? `${yamlReasons[error.code]}：${error.message}` : error.message, ...error.pos);
      }
    }
    try {
      if (kind === 'html') {
        const root = await plugins.html.parsers.html.parse(text, {});
        checkHtml(text, root);
        if (compact) return compactHtml(text, root);
      }
      if (compact && kind === 'js') {
        try {
          const { code } = await globalThis.Terser.minify(text, {
            compress: { defaults: false, booleans: true, computed_props: true, properties: true },
            mangle: false, format: { comments: 'some' },
          });
          return code;
        } catch (error) {
          if (Number.isInteger(error.pos)) throw diagnostic(text, error.message, error.pos);
          throw error;
        }
      }
      return await globalThis.prettier.format(text, { parser, plugins: Object.values(plugins), tabWidth: 2, endOfLine: 'lf' });
    } catch (error) {
      if (typeof error.start === 'number') throw error;
      if (!error.loc?.start) throw error;
      const start = offset(text, error.loc.start);
      const end = error.loc.end ? offset(text, error.loc.end) : start + 1;
      const message = error.message.split('\n')[0].replace(/\s*\(\d+:\d+\)$/, '');
      throw diagnostic(text, message, start, end);
    }
  }
  globalThis.BADevTools ??= {};
  globalThis.BADevTools.formatSource = formatSource;
})();
