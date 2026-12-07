import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = fileURLToPath(new URL('..', import.meta.url));
const taxHubSource = readFileSync(path.join(webRoot, 'src/modules/finance/TaxHubModule.tsx'), 'utf8');
const menuSource = readFileSync(path.join(webRoot, 'src/data/menuData.tsx'), 'utf8');
const genericSource = readFileSync(path.join(webRoot, 'src/components/generic/GenericModulePage.tsx'), 'utf8');

test('TaxHubModule follows AGENTS.md UI guardrails (no bold weights, no size=small, no raw ampersand labels)', () => {
  assert.doesNotMatch(taxHubSource, /fontWeight\s*:\s*['"]?(500|600|700|800|bold)/i);
  assert.doesNotMatch(taxHubSource, /<(b|strong)\b/i);
  assert.doesNotMatch(taxHubSource, /size=["']small["']/i);
  assert.match(taxHubSource, /SePay, Pay2S và HĐĐT/);
  assert.match(taxHubSource, /api\/v1\/integrations\/sepay\/webhook/);
  assert.match(taxHubSource, /api\/v1\/integrations\/pay2s\/webhook/);
});

test('TaxHubModule is registered in sidebar menu and GenericModulePage router', () => {
  assert.match(menuSource, /\/admin\/finance\/tax\/hub/);
  assert.match(genericSource, /TaxHubModule/);
  assert.match(genericSource, /\/finance\/tax\/hub/);
});
