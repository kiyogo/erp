import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = fileURLToPath(new URL('..', import.meta.url));
const customUiSrc = readFileSync(path.join(webRoot, 'src/custom-ui/index.tsx'), 'utf8');
const themeCssSrc = readFileSync(path.join(webRoot, 'src/custom-ui/theme.css'), 'utf8');

test('Select keeps selection label mounted and overlays search input absolutely so trigger width never shifts when opened', () => {
  const selectStart = customUiSrc.indexOf('export const Select: React.FC<SelectProps>');
  const compactStart = customUiSrc.indexOf('export const CompactSelect:');
  assert.ok(selectStart > 0 && compactStart > selectStart, 'Expected Select component block');
  const selectBlock = customUiSrc.slice(selectStart, compactStart);

  // Must keep the label wrapped in ant-select-selection-wrap instead of unmounting it when showSearch opens
  assert.match(selectBlock, /className="ant-select-selection-wrap"/);
  assert.match(selectBlock, /visibility:\s*isSearching\s*&&\s*searchQuery\.length\s*>\s*0\s*\?\s*'hidden'\s*:\s*'visible'/);

  // Search input must be positioned absolutely (inset: 0) with size={1} so it contributes 0px intrinsic width
  assert.match(selectBlock, /position:\s*'absolute'[\s\S]{0,120}inset:\s*0/);
  assert.match(selectBlock, /ref=\{searchInputRef\}[\s\S]{0,120}size=\{1\}/);
});

test('Select and Popover open/close animations avoid horizontal scale shrinking and options truncate with ellipsis', () => {
  const selectEnterBlock = themeCssSrc.match(/@keyframes kSelectEnter\s*\{[\s\S]*?\n\}/)?.[0] || '';
  const popEnterBlock = themeCssSrc.match(/@keyframes kPopEnter\s*\{[\s\S]*?\n\}/)?.[0] || '';
  assert.ok(selectEnterBlock.length > 0, 'Expected kSelectEnter keyframes');
  assert.ok(popEnterBlock.length > 0, 'Expected kPopEnter keyframes');
  assert.doesNotMatch(selectEnterBlock, /scale\(/, 'kSelectEnter must not horizontally scale dropdown width');
  assert.doesNotMatch(popEnterBlock, /scale\(/, 'kPopEnter must not horizontally scale dropdown width');

  assert.match(themeCssSrc, /\.ant-select-dropdown\s+\.ant-select-item\s+span\s*\{[\s\S]*?text-overflow:\s*ellipsis\s*!important/);
});
