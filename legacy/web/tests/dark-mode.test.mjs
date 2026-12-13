import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = fileURLToPath(new URL('..', import.meta.url));
const mainSrc = readFileSync(path.join(webRoot, 'src/main.tsx'), 'utf8');
const darkCss = readFileSync(path.join(webRoot, 'src/dark-mode.css'), 'utf8');

test('dark-mode.css is imported after theme.css and index.css so dark mode tokens win cascade', () => {
  const themeIdx = mainSrc.indexOf('./custom-ui/theme.css');
  const indexIdx = mainSrc.indexOf('./index.css');
  const darkIdx = mainSrc.indexOf('./dark-mode.css');
  assert.ok(themeIdx > 0 && indexIdx > themeIdx && darkIdx > indexIdx, 'dark-mode.css must be imported last in main.tsx');
});

test('dark-mode.css defines dark tokens and styles all core primitives (sidebar, buttons, inputs, selects, switch, tags, tables, modals, drawers)', () => {
  assert.match(darkCss, /color-scheme:\s*dark/);
  assert.match(darkCss, /--antd-bg-container:\s*#161B22/);
  assert.match(darkCss, /\.theme-dark\s+\.kiyovn-menu-item\s+span/);
  assert.match(darkCss, /html\.theme-dark\s+\.ant-btn\b/);
  assert.match(darkCss, /html\.theme-dark\s+\.ant-switch\b/);
  assert.match(darkCss, /html\.theme-dark\s+\.ant-tag-success/);
  assert.match(darkCss, /html\.theme-dark\s+\.ant-table-thead/);
  assert.match(darkCss, /html\.theme-dark\s+\.ant-modal\b/);
  assert.match(darkCss, /html\.theme-dark\s+\.ant-select-dropdown/);
  assert.match(darkCss, /html\.theme-dark\s+\.kiyovn-datepicker-popup/);
  assert.match(darkCss, /html\.theme-dark\s+\.kiyovn-timerangepicker-popup/);
});
