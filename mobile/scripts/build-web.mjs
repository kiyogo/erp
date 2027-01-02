import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build as esbuild } from 'esbuild';
import { FILE_RULES, transformHtml, transformSource } from './transforms.mjs';

const mobile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const web = path.resolve(mobile, '../legacy/web');
const out = path.join(mobile, 'www');
const require = createRequire(path.join(web, 'package.json'));
const { build } = await import(pathToFileURL(path.join(path.dirname(require.resolve('vite/package.json')), 'dist/node/index.js')).href);

const source = `${path.join(web, 'src')}${path.sep}`;
const seen = new Set();
// Cấu hình PostCSS và Tailwind của web đọc đường dẫn theo thư mục hiện tại.
process.chdir(web);
await build({
  root: web,
  configFile: path.join(web, 'vite.config.ts'),
  base: '/',
  logLevel: 'warn',
  plugins: [{
    name: 'kiyo-mobile',
    enforce: 'pre',
    transform(code, id) {
      const file = id.split('?')[0];
      if (!file.startsWith(source) || !/\.[cm]?tsx?$/.test(file)) return null;
      const relative = path.relative(source, file).split(path.sep).join('/');
      if (FILE_RULES[relative]) seen.add(relative);
      const result = transformSource(relative, code);
      return result === code ? null : { code: result, map: null };
    },
  }],
  build: { outDir: out, emptyOutDir: true },
});
const missing = Object.keys(FILE_RULES).filter((file) => !seen.has(file));
if (missing.length) throw new Error(`Web không còn dùng các tệp cần thay: ${missing.join(', ')}`);

await esbuild({ entryPoints: [path.join(mobile, 'src/main.js')], outfile: path.join(out, 'kiyo-bridge.js'), bundle: true, minify: true, format: 'iife', target: ['chrome100', 'safari16'], supported: { 'dynamic-import': true } });
const index = path.join(out, 'index.html');
await writeFile(index, transformHtml(await readFile(index, 'utf8')));
console.log('Đã tạo bản web cho ứng dụng tại mobile/www');
