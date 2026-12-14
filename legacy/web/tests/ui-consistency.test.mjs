import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = fileURLToPath(new URL('..', import.meta.url));
const srcRoot = path.join(webRoot, 'src');

function collectUiTsxFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(webRoot, full);
    if (entry.isDirectory()) {
      if (rel.startsWith('src/features/documents/editor')) continue;
      collectUiTsxFiles(full, out);
    } else if (entry.name.endsWith('.tsx')) {
      if (
        rel.endsWith('PrintPreviewModal.tsx') ||
        rel.endsWith('DocxEditorModal.tsx') ||
        rel.endsWith('QRCode.tsx')
      ) {
        continue;
      }
      out.push(rel);
    }
  }
  return out;
}

const uiFiles = collectUiTsxFiles(srcRoot);

test('100% of web UI form/action controls obey uniform 32px standard (no size="small")', () => {
  const hits = [];
  const re = /<(?:Button|Select|Input|InputNumber|DatePicker|TimePicker|TimeRangePicker|AutoComplete|Cascader)\b[^>]*\bsize=["']small["']/g;
  for (const rel of uiFiles) {
    const src = readFileSync(path.join(webRoot, rel), 'utf8');
    if (re.test(src)) hits.push(rel);
    re.lastIndex = 0;
  }
  assert.deepEqual(hits, [], `Controls with size="small" found: ${hits.join(', ')}`);
});

test('100% of web UI files avoid bold fontWeight declarations (normal 400 weight standard)', () => {
  const hits = [];
  const re = /fontWeight\s*:\s*(?:[5-9]00|['"]bold['"]|['"][5-9]00['"])/g;
  for (const rel of uiFiles) {
    const src = readFileSync(path.join(webRoot, rel), 'utf8');
    if (re.test(src)) hits.push(rel);
    re.lastIndex = 0;
  }
  assert.deepEqual(hits, [], `Bold fontWeight found in: ${hits.join(', ')}`);
});

test('index.css and dark-mode.css expose identical semantic KIYOVN surface/text/border tokens', () => {
  const indexCss = readFileSync(path.join(srcRoot, 'index.css'), 'utf8');
  const darkCss = readFileSync(path.join(srcRoot, 'dark-mode.css'), 'utf8');
  for (const token of [
    '--bg-page:',
    '--bg-surface:',
    '--bg-subtle:',
    '--border-color:',
    '--text-primary:',
    '--text-secondary:',
    '--text-muted:',
    '--color-accent-soft:',
  ]) {
    assert.ok(indexCss.includes(token), `index.css missing ${token}`);
    assert.ok(darkCss.includes(token), `dark-mode.css missing ${token}`);
  }
});
