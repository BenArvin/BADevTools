import { build } from 'esbuild';
import { copyFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const dest = path.join(root, 'docs/tools/format/vendor');
await mkdir(path.join(dest, 'plugins'), { recursive: true });
const files = ['standalone.js', 'LICENSE', 'THIRD-PARTY-NOTICES.md', ...['babel', 'estree', 'yaml', 'html'].map(p => `plugins/${p}.js`)];
for (const file of files) await copyFile(path.join(root, 'node_modules/prettier', file), path.join(dest, file));
await copyFile(path.join(root, 'node_modules/yaml/LICENSE'), path.join(dest, 'LICENSE-yaml'));
await copyFile(path.join(root, 'node_modules/jsonc-parser/LICENSE.md'), path.join(dest, 'LICENSE-jsonc-parser'));
await copyFile(path.join(root, 'node_modules/terser/LICENSE'), path.join(dest, 'LICENSE-terser'));
await build({
  entryPoints: [path.join(root, 'node_modules/terser/dist/bundle.min.js')],
  bundle: false, minify: true, platform: 'browser', target: 'es2020',
  outfile: path.join(dest, 'terser.js'),
});
await build({
  stdin: { contents: 'export {visit, parseTree, printParseErrorCode, createScanner, format, applyEdits} from "jsonc-parser"; export {parseAllDocuments, stringify, isMap, isSeq, isScalar, isAlias} from "yaml";', resolveDir: root },
  bundle: true, minify: true, platform: 'browser', format: 'iife', globalName: 'formatParsers',
  footer: { js: 'globalThis.formatParsers = formatParsers;' }, target: 'es2020',
  outfile: path.join(dest, 'parsers.js'),
});
