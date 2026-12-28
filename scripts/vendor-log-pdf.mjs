import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const vendor = new URL('docs/tools/log/vendor/', root);
const pdf = new URL('node_modules/pdfmake/', root);
const fonts = new URL('node_modules/@fontsource/noto-sans-sc/', root);
await mkdir(vendor, { recursive: true });
const engine = await readFile(new URL('build/pdfmake.min.js', pdf), 'utf8');
const font = await readFile(new URL('files/noto-sans-sc-chinese-simplified-400-normal.woff', fonts));
const container = { fonts: { LogSans: { normal: 'LogSans.woff' } }, vfs: { 'LogSans.woff': font.toString('base64') } };
await writeFile(new URL('log-pdf.js', vendor), engine.replace(/^\/\/# sourceMappingURL=.*$/m, '') + '\n;pdfMake.addFontContainer(' + JSON.stringify(container) + ');\n');
await copyFile(new URL('LICENSE', pdf), new URL('LICENSE-pdfmake', vendor));
await copyFile(new URL('LICENSE', fonts), new URL('LICENSE-NotoSansSC', vendor));
